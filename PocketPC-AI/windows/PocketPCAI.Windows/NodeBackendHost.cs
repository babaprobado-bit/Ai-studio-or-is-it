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
    private readonly object _diagnosticLock = new();
    private readonly Queue<string> _diagnostics = new();
    private string _lastError = string.Empty;

    private void AddDiagnostic(string? stream, string? line)
    {
        if (string.IsNullOrWhiteSpace(line)) return;
        lock (_diagnosticLock)
        {
            _diagnostics.Enqueue((stream ?? "node") + ": " + line.Trim());
            while (_diagnostics.Count > 40) _diagnostics.Dequeue();
            _lastError = string.Join(Environment.NewLine, _diagnostics);
        }
    }

    public string DataDirectory { get; } = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "PocketPC AI", "state");
    public string ProjectRoot { get; private set; }
    public bool IsRunning => _process is { HasExited: false };

    public NodeBackendHost() { ProjectRoot = LocateProjectRoot(); }

    public async Task StartAsync(bool lanMode, CancellationToken cancellationToken = default)
    {
        await StopAsync();
        ProjectRoot = LocateProjectRoot();
        var serverEntry = Path.Combine(ProjectRoot, "src", "server.mjs");
        if (!File.Exists(serverEntry)) throw new FileNotFoundException("PocketPC server files are missing.", serverEntry);
        Directory.CreateDirectory(DataDirectory);
        var nodePath = LocateNodeRuntime();
        var startInfo = new ProcessStartInfo { FileName = nodePath, WorkingDirectory = ProjectRoot, UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true };
        startInfo.ArgumentList.Add("src/server.mjs");
        if (lanMode) startInfo.ArgumentList.Add("--lan");
        startInfo.Environment["PORT"] = LocalPort.ToString();
        startInfo.Environment["LOCAL_PANEL_PORT"] = LanLocalPanelPort.ToString();
        startInfo.Environment["POCKETPC_DATA_DIR"] = DataDirectory;
        startInfo.Environment["NO_COLOR"] = "1";
        lock (_diagnosticLock) { _diagnostics.Clear(); _lastError = string.Empty; }
        var process = new Process { StartInfo = startInfo, EnableRaisingEvents = true };
        process.OutputDataReceived += (_, args) => AddDiagnostic("stdout", args.Data);
        process.ErrorDataReceived += (_, args) => AddDiagnostic("stderr", args.Data);
        if (!process.Start()) throw new InvalidOperationException("PocketPC server could not be started.");
        process.BeginOutputReadLine(); process.BeginErrorReadLine(); _process = process;
        var healthUri = new Uri("http://127.0.0.1:" + LanLocalPanelPort + "/api/health");
        var deadline = DateTime.UtcNow.AddSeconds(18);
        while (DateTime.UtcNow < deadline)
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (process.HasExited) throw new InvalidOperationException("PocketPC server stopped during startup." + Environment.NewLine + Environment.NewLine +
                    (string.IsNullOrWhiteSpace(_lastError) ? "Node process exited without diagnostic output." : _lastError));
            try
            {
                using var response = await _healthClient.GetAsync(healthUri, cancellationToken);
                if (response.IsSuccessStatusCode && (await response.Content.ReadAsStringAsync(cancellationToken)).Contains("\"ok\":true", StringComparison.Ordinal)) return;
            }
            catch (HttpRequestException) { }
            catch (TaskCanceledException) when (!cancellationToken.IsCancellationRequested) { }
            await Task.Delay(250, cancellationToken);
        }
        await StopAsync();
        throw new TimeoutException("PocketPC server did not become ready. " + (_lastError.Length == 0 ? "Ports 8787 or 8788 may already be in use." : _lastError));
    }

    public async Task StopAsync()
    {
        var process = _process; _process = null;
        if (process is null) return;
        try { if (!process.HasExited) { process.Kill(entireProcessTree: true); await process.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(6)); } }
        catch (InvalidOperationException) { } catch (System.ComponentModel.Win32Exception) { } catch (TimeoutException) { }
        finally { process.Dispose(); }
    }

    private string LocateProjectRoot()
    {
        var bundledRoot = Path.Combine(_baseDirectory, "PocketPC-AI");
        if (File.Exists(Path.Combine(bundledRoot, "src", "server.mjs"))) return bundledRoot;
        var current = new DirectoryInfo(_baseDirectory);
        while (current is not null)
        {
            if (File.Exists(Path.Combine(current.FullName, "src", "server.mjs")) && Directory.Exists(Path.Combine(current.FullName, "tools"))) return current.FullName;
            var nested = Path.Combine(current.FullName, "PocketPC-AI");
            if (File.Exists(Path.Combine(nested, "src", "server.mjs"))) return nested;
            current = current.Parent;
        }
        throw new DirectoryNotFoundException("PocketPC server files were not found beside the Windows application.");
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
        throw new FileNotFoundException("Bundled Node.js runtime is missing. Re-download the complete Windows package.");
    }

    public async ValueTask DisposeAsync() { await StopAsync(); _healthClient.Dispose(); }
}