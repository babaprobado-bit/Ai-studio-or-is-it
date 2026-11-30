using System.IO;
using System.ComponentModel;
using System.Diagnostics;
using Microsoft.Web.WebView2.Core;
using System.Windows;
using Forms = System.Windows.Forms;
using Drawing = System.Drawing;
using WpfMessageBox = System.Windows.MessageBox;
using WpfMessageBoxButton = System.Windows.MessageBoxButton;
using WpfMessageBoxImage = System.Windows.MessageBoxImage;
using WpfMessageBoxResult = System.Windows.MessageBoxResult;

namespace PocketPCAI.Windows;

public partial class MainWindow : Window
{
    private readonly NodeBackendHost _backend = new();
    private Forms.NotifyIcon? _trayIcon;
    private Forms.ToolStripMenuItem? _trayStatusItem;
    private Forms.ToolStripMenuItem? _disablePhoneTrayItem;
    private bool _isLanMode;
    private bool _webViewReady;
    private bool _isClosing;
    private bool _allowClose;

    public MainWindow()
    {
        InitializeComponent();
        DisablePhoneButton.IsEnabled = false;
    }

    private async void Window_Loaded(object sender, RoutedEventArgs e)
    {
        try
        {
            StatusText.Text = "Starting local service…";
            await _backend.StartAsync(lanMode: false);
            await InitializeWebViewAsync();
            SetupTrayIcon();
            ConnectionModeText.Text = "LOCAL ONLY";
            StatusText.Text = "Windows service is running";
            EnablePhoneButton.IsEnabled = true;
            UpdateTrayStatus();
        }
        catch (Exception error)
        {
            await _backend.StopAsync();
            StatusText.Text = "Startup failed";
            EnablePhoneButton.IsEnabled = false;
            WpfMessageBox.Show(this,
                error.Message + Environment.NewLine + Environment.NewLine +
                "The Windows package must include the Runtime and PocketPC-AI folders.",
                "PocketPC AI could not start", WpfMessageBoxButton.OK, WpfMessageBoxImage.Error);
        }
    }

    private void SetupTrayIcon()
    {
        var menu = new Forms.ContextMenuStrip();
        var openItem = new Forms.ToolStripMenuItem("Open PocketPC AI");
        openItem.Click += (_, _) => Dispatcher.Invoke(RestoreFromTray);
        menu.Items.Add(openItem);
        menu.Items.Add(new Forms.ToolStripSeparator());

        _trayStatusItem = new Forms.ToolStripMenuItem("Mode: Local only") { Enabled = false };
        menu.Items.Add(_trayStatusItem);

        _disablePhoneTrayItem = new Forms.ToolStripMenuItem("Disable phone access");
        _disablePhoneTrayItem.Click += (_, _) => Dispatcher.Invoke(() =>
        {
            RestoreFromTray();
            _ = DisablePhoneAccessAsync();
        });
        menu.Items.Add(_disablePhoneTrayItem);
        menu.Items.Add(new Forms.ToolStripSeparator());

        var exitItem = new Forms.ToolStripMenuItem("Exit and stop service");
        exitItem.Click += (_, _) => Dispatcher.Invoke(new Action(Close));
        menu.Items.Add(exitItem);

        _trayIcon = new Forms.NotifyIcon
        {
            Icon = Drawing.SystemIcons.Application,
            Text = "PocketPC AI | Local only",
            ContextMenuStrip = menu,
            Visible = false
        };
        _trayIcon.DoubleClick += (_, _) => Dispatcher.Invoke(RestoreFromTray);
    }

    private void UpdateTrayStatus()
    {
        var mode = _isLanMode ? "Phone access ON" : "Local only";
        if (_trayStatusItem is not null) _trayStatusItem.Text = "Mode: " + mode;
        if (_disablePhoneTrayItem is not null) _disablePhoneTrayItem.Enabled = _isLanMode;
        if (_trayIcon is not null) _trayIcon.Text = "PocketPC AI | " + mode;
    }

    private void Window_StateChanged(object? sender, EventArgs e)
    {
        if (WindowState != WindowState.Minimized || _trayIcon is null || _isClosing) return;
        ShowInTaskbar = false;
        Hide();
        _trayIcon.Visible = true;
        _trayIcon.ShowBalloonTip(
            2500,
            "PocketPC AI is still running",
            "The service stays active in the notification area. Double-click the icon to reopen it.",
            Forms.ToolTipIcon.Info);
    }

    private void RestoreFromTray()
    {
        ShowInTaskbar = true;
        if (!IsVisible) Show();
        WindowState = WindowState.Normal;
        Activate();
        if (_trayIcon is not null) _trayIcon.Visible = false;
    }

    private async Task InitializeWebViewAsync()
    {
        Directory.CreateDirectory(_backend.WebViewDataDirectory);
        var environment = await CoreWebView2Environment.CreateAsync(
            browserExecutableFolder: null, userDataFolder: _backend.WebViewDataDirectory);
        await AppWebView.EnsureCoreWebView2Async(environment);
        var core = AppWebView.CoreWebView2;

        core.Settings.AreDefaultContextMenusEnabled = false;
        core.Settings.AreDevToolsEnabled = false;
        core.Settings.IsStatusBarEnabled = false;
        core.Settings.IsZoomControlEnabled = false;
        core.Settings.AreBrowserAcceleratorKeysEnabled = false;
        core.Settings.IsBuiltInErrorPageEnabled = false;

        if (!File.Exists(Path.Combine(_backend.AiStudioWebDirectory, "index.html")))
            throw new FileNotFoundException("AI Studio web application files are missing from the Windows package.", _backend.AiStudioWebDirectory);
        core.SetVirtualHostNameToFolderMapping(
            "aistudio.local",
            _backend.AiStudioWebDirectory,
            CoreWebView2HostResourceAccessKind.Allow);

        core.PermissionRequested += (_, args) =>
        {
            if (args.PermissionKind != CoreWebView2PermissionKind.Microphone) return;
            var isAiStudioOrigin =
                Uri.TryCreate(args.Uri, UriKind.Absolute, out var permissionUri) &&
                permissionUri.Scheme == Uri.UriSchemeHttps &&
                permissionUri.Host.Equals("aistudio.local", StringComparison.OrdinalIgnoreCase);
            var allowMicrophone = false;
            if (isAiStudioOrigin && args.IsUserInitiated)
            {
                var answer = WpfMessageBox.Show(this,
                    "AI Studio wants to use the microphone for local Turkish voice commands. " +
                    "Audio is processed on this device. Allow microphone access?",
                    "Allow AI Studio microphone", WpfMessageBoxButton.YesNo,
                    WpfMessageBoxImage.Question, WpfMessageBoxResult.No);
                allowMicrophone = answer == WpfMessageBoxResult.Yes;
            }
            args.State = allowMicrophone
                ? CoreWebView2PermissionState.Allow
                : CoreWebView2PermissionState.Deny;
            args.SavesInProfile = false;
            args.Handled = true;
        };

        core.NavigationStarting += (_, args) =>
        {
            if (!IsAllowedLocalNavigation(args.Uri))
            {
                args.Cancel = true;
                StatusText.Text = "Blocked navigation outside AI Studio and its local PocketPC service";
            }
        };
        core.NewWindowRequested += (_, args) =>
        {
            args.Handled = true;
            StatusText.Text = "External pop-up blocked";
        };
        core.ScreenCaptureStarting += (_, args) =>
        {
            var answer = WpfMessageBox.Show(this,
                "A connected phone is requesting a live view of a Windows screen or window. " +
                "Continue to the Windows screen-selection prompt?",
                "Allow screen sharing", WpfMessageBoxButton.YesNo, WpfMessageBoxImage.Question, WpfMessageBoxResult.No);
            args.Cancel = answer != WpfMessageBoxResult.Yes;
        };
        core.ProcessFailed += (_, _) =>
        {
            Dispatcher.Invoke(() => StatusText.Text = "The embedded web view stopped unexpectedly");
        };

        AppWebView.Source = new Uri("https://aistudio.local/index.html");
        _webViewReady = true;
    }

    private static bool IsAllowedLocalNavigation(string value)
    {
        if (!Uri.TryCreate(value, UriKind.Absolute, out var uri)) return false;
        if (uri.Scheme == Uri.UriSchemeHttps &&
            uri.Host.Equals("aistudio.local", StringComparison.OrdinalIgnoreCase) &&
            uri.Port == 443) return true;
        if (uri.Scheme != Uri.UriSchemeHttp || uri.Port is not (8787 or 8788)) return false;
        return uri.IsLoopback &&
            (uri.Host.Equals("127.0.0.1", StringComparison.OrdinalIgnoreCase) ||
             uri.Host.Equals("localhost", StringComparison.OrdinalIgnoreCase));
    }

    private async void EnablePhone_Click(object sender, RoutedEventArgs e)
    {
        if (_isLanMode || !_backend.IsRunning) return;
        var answer = WpfMessageBox.Show(this,
            "This enables an HTTPS endpoint for paired Android phones on your private Wi-Fi network. " +
            "The Windows panel remains loopback-only, and each phone still needs a one-time pairing code. Continue?",
            "Enable Android connection", WpfMessageBoxButton.YesNo, WpfMessageBoxImage.Warning, WpfMessageBoxResult.No);
        if (answer != WpfMessageBoxResult.Yes) return;

        EnablePhoneButton.IsEnabled = false;
        StatusText.Text = "Preparing this Windows device for secure pairing…";
        try
        {
            await RunLanCertificateSetupAsync();
            await _backend.StartAsync(lanMode: true);
            _isLanMode = true;
            ConnectionModeText.Text = "HTTPS LAN ENABLED";
            DisablePhoneButton.IsEnabled = true;
            StatusText.Text = "Secure phone endpoint is running";
            NavigateToLocalPanel(lanMode: true);
        }
        catch (Exception error)
        {
            _isLanMode = false;
            ConnectionModeText.Text = "LOCAL ONLY";
            DisablePhoneButton.IsEnabled = false;
            StatusText.Text = "Phone access was not enabled";
            WpfMessageBox.Show(this, error.Message, "Could not enable phone access",
                WpfMessageBoxButton.OK, WpfMessageBoxImage.Error);
        }
        finally
        {
            EnablePhoneButton.IsEnabled = !_isLanMode && _backend.IsRunning;
            UpdateTrayStatus();
        }
    }

    private async Task RunLanCertificateSetupAsync()
    {
        var script = Path.Combine(_backend.ProjectRoot, "tools", "setup-lan.ps1");
        if (!File.Exists(script)) throw new FileNotFoundException("The LAN certificate setup script is missing.", script);
        var configFile = Path.Combine(_backend.DataDirectory, "lan-config.json");
        if (File.Exists(configFile)) return;

        var powershell = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.Windows),
            @"System32\WindowsPowerShell\v1.0\powershell.exe");
        var startInfo = new ProcessStartInfo
        {
            FileName = powershell,
            WorkingDirectory = _backend.ProjectRoot,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true
        };
        startInfo.ArgumentList.Add("-NoProfile");
        startInfo.ArgumentList.Add("-ExecutionPolicy");
        startInfo.ArgumentList.Add("Bypass");
        startInfo.ArgumentList.Add("-File");
        startInfo.ArgumentList.Add(script);
        startInfo.Environment["POCKETPC_DATA_DIR"] = _backend.DataDirectory;

        using var process = Process.Start(startInfo)
            ?? throw new InvalidOperationException("Could not start Windows certificate setup.");
        var outputTask = process.StandardOutput.ReadToEndAsync();
        var errorTask = process.StandardError.ReadToEndAsync();
        await process.WaitForExitAsync();
        var errorOutput = await errorTask;
        _ = await outputTask; // Local certificate fingerprint output is not persisted.
        if (process.ExitCode != 0)
        {
            var safeError = string.IsNullOrWhiteSpace(errorOutput)
                ? "Windows certificate setup did not complete."
                : errorOutput.Trim();
            throw new InvalidOperationException(safeError);
        }
    }

    private async void DisablePhone_Click(object sender, RoutedEventArgs e)
    {
        await DisablePhoneAccessAsync();
    }

    private async Task DisablePhoneAccessAsync()
    {
        if (!_isLanMode) return;
        var answer = WpfMessageBox.Show(this,
            "This stops the HTTPS phone endpoint and closes active remote viewing sessions. " +
            "The local Windows application remains available.",
            "Disable phone access", WpfMessageBoxButton.YesNo, WpfMessageBoxImage.Warning, WpfMessageBoxResult.No);
        if (answer != WpfMessageBoxResult.Yes) return;

        DisablePhoneButton.IsEnabled = false;
        StatusText.Text = "Stopping remote phone access…";
        try
        {
            await _backend.StartAsync(lanMode: false);
            _isLanMode = false;
            ConnectionModeText.Text = "LOCAL ONLY";
            StatusText.Text = "Remote access is off";
            NavigateToLocalPanel(lanMode: false);
        }
        catch (Exception error)
        {
            StatusText.Text = "Could not restart local service";
            WpfMessageBox.Show(this, error.Message, "PocketPC AI", WpfMessageBoxButton.OK, WpfMessageBoxImage.Error);
        }
        finally
        {
            EnablePhoneButton.IsEnabled = !_isLanMode && _backend.IsRunning;
            DisablePhoneButton.IsEnabled = _isLanMode && _backend.IsRunning;
            UpdateTrayStatus();
        }
    }

    private void NavigateToLocalPanel(bool lanMode)
    {
        if (!_webViewReady) return;
        StatusText.Text = lanMode
            ? "AI Studio is running · secure Wi-Fi lobby is enabled"
            : "AI Studio is running · phone access is local-only";
    }

    private async void Window_Closing(object? sender, CancelEventArgs e)
    {
        if (_allowClose) return;
        e.Cancel = true;
        if (_isClosing) return;
        _isClosing = true;

        EnablePhoneButton.IsEnabled = false;
        DisablePhoneButton.IsEnabled = false;
        StatusText.Text = "Stopping PocketPC AI…";
        try
        {
            await _backend.DisposeAsync();
            AppWebView.CoreWebView2?.Stop();
        }
        catch { }
        finally
        {
            if (_trayIcon is not null)
            {
                _trayIcon.Visible = false;
                _trayIcon.Dispose();
                _trayIcon = null;
            }
            _allowClose = true;
            Close();
        }
    }
}
