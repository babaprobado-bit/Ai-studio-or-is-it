using System.IO;
using System.Diagnostics;
using System.Net.Http;

namespace PocketPCAI.Windows;

internal sealed class NodeBackendHost : IAsyncDisposable
{
    private const int LocalPort = 8787;
    private const int LanLocalPanelPort = 8788;
    private readonly string _baseDirectory = AppContext.BaseDirectory;
    private readonly HttpClient _healthClient = new() { Timeout = TimeSpan.FromMilliseconds(700) };
    private Process? _process;
    private string _lastError = string.Empty;

    public string DataDirectory { get; } = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "PocketPC AI", "state");
    public string WebViewDataDirectory { get; } = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "PocketPC AI", "webview");
    public string ProjectRoot { get; private set; } = string.Empty;
    public string AiStudioWebDirectory => Path.Combine(_baseDirectory, "AI-Studio", "dist");
    public bool IsRunning => _process is { HasExited: false };

    public string GetLocalUrl(bool lanMode)
    {
        var port = lanMode ? LanLocalPanelPort : LocalPort;
        return "http://127.0.0.1:" + port + "/";
    }

    public async Task StartAsync(bool lanMode, CancellationToken cancellationToken = default)
    {
        await StopAsync();
        ProjectRoot = LocateProjectRoot();
        var serverEntry = Path.Combine(ProjectRoot, "src", "server.mjs");
        if (!File.Exists(serverEntry))
            throw new FileNotFoundException("PocketPC AI server files are missing.", serverEntry);
        if (!File.Exists(Path.Combine(AiStudioWebDirectory, "index.html")))
            throw new FileNotFoundException("AI Studio web UI is missing. Re-download the complete AI Studio Windows package.", AiStudioWebDirectory);

        Directory.CreateDirectory(DataDirectory);
        Directory.CreateDirectory(WebViewDataDirectory);
        var nodePath = LocateNodeRuntime();

        var startInfo = new ProcessStartInfo
        {
            FileName = nodePath,
            WorkingDirectory = ProjectRoot,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true
        };
        startInfo.ArgumentList.Add("src/server.mjs");
        if (lanMode) startInfo.ArgumentList.Add("--lan");
        startInfo.Environment["PORT"] = LocalPort.ToString();
        startInfo.Environment["LOCAL_PANEL_PORT"] = LanLocalPanelPort.ToString();
        startInfo.Environment["POCKETPC_DATA_DIR"] = DataDirectory;
        startInfo.Environment["NO_COLOR"] = "1";

        _lastError = string.Empty;
        var process = new Process { StartInfo = startInfo, EnableRaisingEvents = true };
        process.OutputDataReceived += (_, _) => { }; // Pairing codes and LAN details are never persisted.
        process.ErrorDataReceived += (_, args) =>
        {
            if (!string.IsNullOrWhiteSpace(args.Data))
                _lastError = args.Data.Length > 500 ? args.Data[..500] : args.Data;
        };

        if (!process.Start())
            throw new InvalidOperationException("The PocketPC AI local service could not be started.");
        process.BeginOutputReadLine();
        process.BeginErrorReadLine();
        _process = process;

        var healthPort = LanLocalPanelPort;
        var healthUri = new Uri("http://127.0.0.1:" + healthPort + "/api/health");
        var deadline = DateTime.UtcNow.AddSeconds(18);
        while (DateTime.UtcNow < deadline)
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (process.HasExited)
                throw new InvalidOperationException("PocketPC AI service stopped during startup. " + _lastError);

            try
            {
                using var response = await _healthClient.GetAsync(healthUri, cancellationToken);
                if (response.IsSuccessStatusCode)
                {
                    var body = await response.Content.ReadAsStringAsync(cancellationToken);
                    if (body.Contains("\"ok\":true", StringComparison.Ordinal)) return;
                }
            }
            catch (HttpRequestException) { }
            catch (TaskCanceledException) when (!cancellationToken.IsCancellationRequested) { }

            await Task.Delay(250, cancellationToken);
        }

        await StopAsync();
        throw new TimeoutException("PocketPC AI service did not become ready. " +
            (_lastError.Length == 0 ? "Check whether ports 8787 or 8788 are already in use." : _lastError));
    }

    public async Task StopAsync()
    {
        var process = _process;
        _process = null;
        if (process is null) return;
        try
        {
            if (!process.HasExited)
            {
                process.Kill(entireProcessTree: true);
                await process.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(6));
            }
        }
        catch (InvalidOperationException) { }
        catch (System.ComponentModel.Win32Exception) { }
        catch (TimeoutException) { }
        finally { process.Dispose(); }
    }

    private string LocateProjectRoot()
    {
        var bundledRoot = Path.Combine(_baseDirectory, "PocketPC-AI");
        if (File.Exists(Path.Combine(bundledRoot, "src", "server.mjs"))) return bundledRoot;

        var current = new DirectoryInfo(_baseDirectory);
        while (current is not null)
        {
            if (File.Exists(Path.Combine(current.FullName, "src", "server.mjs")) &&
                Directory.Exists(Path.Combine(current.FullName, "web")))
                return current.FullName;

            var nested = Path.Combine(current.FullName, "PocketPC-AI");
            if (File.Exists(Path.Combine(nested, "src", "server.mjs"))) return nested;
            current = current.Parent;
        }

        throw new DirectoryNotFoundException("PocketPC AI service files were not found beside the Windows application.");
    }

    private string LocateNodeRuntime()
    {
        var bundledNode = Path.Combine(_baseDirectory, "Runtime", "node.exe");
        if (File.Exists(bundledNode)) return bundledNode;

        var pathValue = Environment.GetEnvironmentVariable("PATH") ?? string.Empty;
        foreach (var item in pathValue.Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries))
        {
            var candidate = Path.Combine(item.Trim(), "node.exe");
            if (File.Exists(candidate)) return candidate;
        }
        throw new FileNotFoundException("The bundled Node.js runtime is missing. Re-download the complete Windows package.");
    }

    public async ValueTask DisposeAsync()
    {
        await StopAsync();
        _healthClient.Dispose();
    }
}
