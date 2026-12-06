using System.ComponentModel;
using System.Net.Http;
using System.Net.Http.Json;
using System.Text.Json;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Threading;
using System.IO;
using System.Diagnostics;
using Forms = System.Windows.Forms;
using Drawing = System.Drawing;
using WpfMessageBox = System.Windows.MessageBox;
using WpfMessageBoxButton = System.Windows.MessageBoxButton;
using WpfMessageBoxImage = System.Windows.MessageBoxImage;

namespace PocketPCAI.Windows;

public partial class MainWindow : Window
{
    private readonly NodeBackendHost _backend = new();
    private readonly HttpClient _localClient = new() { Timeout = TimeSpan.FromSeconds(3) };
    private readonly DispatcherTimer _refreshTimer = new() { Interval = TimeSpan.FromSeconds(2) };
    private Forms.NotifyIcon? _trayIcon;
    private bool _isClosing;
    private bool _isStarting;
    private AiStudioWindow? _aiStudioWindow;

    public MainWindow()
    {
        InitializeComponent();
        _refreshTimer.Tick += async (_, _) => await RefreshServerInfoAsync();
    }

    private void Window_Loaded(object sender, RoutedEventArgs e)
    {
        SetStoppedState();
        SetupTrayIcon();
        FooterStatusText.Text = "Sunucu otomatik başlatılmaz. Başlat düğmesine basınca QR ve lobi kodu oluşturulur.";
    }

    private void SetupTrayIcon()
    {
        var menu = new Forms.ContextMenuStrip();
        var openItem = new Forms.ToolStripMenuItem("PocketPC Server panelini aç");
        openItem.Click += (_, _) => Dispatcher.Invoke(RestoreFromTray);
        menu.Items.Add(openItem);
        menu.Items.Add(new Forms.ToolStripSeparator());
        var stopItem = new Forms.ToolStripMenuItem("Sunucuyu durdur");
        stopItem.Click += async (_, _) => await Dispatcher.InvokeAsync(StopServerAsync);
        menu.Items.Add(stopItem);
        menu.Items.Add(new Forms.ToolStripSeparator());
        var exitItem = new Forms.ToolStripMenuItem("Çıkış");
        exitItem.Click += (_, _) => Dispatcher.Invoke(Close);
        menu.Items.Add(exitItem);
        _trayIcon = new Forms.NotifyIcon { Icon = Drawing.SystemIcons.Shield, Text = "PocketPC Server | Kapalı", ContextMenuStrip = menu, Visible = false };
        _trayIcon.DoubleClick += (_, _) => Dispatcher.Invoke(RestoreFromTray);
    }

    private void RestoreFromTray()
    {
        ShowInTaskbar = true;
        if (!IsVisible) Show();
        WindowState = WindowState.Normal;
        Activate();
        if (_trayIcon is not null) _trayIcon.Visible = false;
    }

    private async void Start_Click(object sender, RoutedEventArgs e) => await StartServerAsync();
    private void OpenAiStudio_Click(object sender, RoutedEventArgs e) => OpenAiStudio(withPocketPc: false);
    private async void OpenAiStudioPocketPc_Click(object sender, RoutedEventArgs e)
    {
        if (await StartServerAsync()) OpenAiStudio(withPocketPc: true);
    }

    private void OpenAiStudio(bool withPocketPc)
    {
        if (_aiStudioWindow is { IsVisible: true })
        {
            _aiStudioWindow.NavigateMode(withPocketPc);
            _aiStudioWindow.Activate();
            return;
        }
        _aiStudioWindow = new AiStudioWindow(withPocketPc);
        _aiStudioWindow.Closed += (_, _) => _aiStudioWindow = null;
        _aiStudioWindow.Show();
    }
    private async void Stop_Click(object sender, RoutedEventArgs e) => await StopServerAsync();

    private async Task<bool> StartServerAsync()
    {
        if (_backend.IsRunning) return true;
        if (_isStarting) return false;
        _isStarting = true;
        StartButton.IsEnabled = false;
        StopButton.IsEnabled = false;
        StatusText.Text = "Güvenli sunucu hazırlanıyor…";
        FooterStatusText.Text = "Yerel ağ sertifikası hazırlanıyor.";
        try
        {
            await RunLanCertificateSetupAsync();
            await _backend.StartAsync(lanMode: true);
            await RefreshServerInfoAsync();
            _refreshTimer.Start();
            SetRunningState();
            FooterStatusText.Text = "Sunucu açık. Yalnızca eşleştirilmiş telefonlar erişebilir.";
            return true;
        }
        catch (Exception error)
        {
            await _backend.StopAsync();
            SetStoppedState();
            FooterStatusText.Text = "Sunucu başlatılamadı: " + error.Message;
            WpfMessageBox.Show(this, error.Message, "PocketPC sunucusu başlatılamadı", WpfMessageBoxButton.OK, WpfMessageBoxImage.Error);
            return false;
        }
        finally
        {
            _isStarting = false;
            StartButton.IsEnabled = !_backend.IsRunning;
            StopButton.IsEnabled = _backend.IsRunning;
        }
    }

    private async Task RunLanCertificateSetupAsync()
    {
        var script = Path.Combine(_backend.ProjectRoot, "tools", "setup-lan.ps1");
        if (!File.Exists(script)) throw new FileNotFoundException("LAN sertifika kurulum dosyası bulunamadı.", script);

        if (IsLanConfigurationUsable(Path.Combine(_backend.DataDirectory, "lan-config.json"))) return;

        var powershell = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), @"System32\\WindowsPowerShell\\v1.0\\powershell.exe");
        var startInfo = new ProcessStartInfo
        {
            FileName = powershell,
            WorkingDirectory = _backend.ProjectRoot,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true
        };
        startInfo.ArgumentList.Add("-NoLogo");
        startInfo.ArgumentList.Add("-NoProfile");
        startInfo.ArgumentList.Add("-NonInteractive");
        startInfo.ArgumentList.Add("-ExecutionPolicy");
        startInfo.ArgumentList.Add("Bypass");
        startInfo.ArgumentList.Add("-File");
        startInfo.ArgumentList.Add(script);
        startInfo.Environment["POCKETPC_DATA_DIR"] = _backend.DataDirectory;

        using var process = Process.Start(startInfo) ?? throw new InvalidOperationException("Sertifika işlemi başlatılamadı.");
        var outputTask = process.StandardOutput.ReadToEndAsync();
        var errorTask = process.StandardError.ReadToEndAsync();
        using var timeout = new CancellationTokenSource(TimeSpan.FromMinutes(2));
        try
        {
            await process.WaitForExitAsync(timeout.Token);
        }
        catch (OperationCanceledException)
        {
            try { process.Kill(entireProcessTree: true); } catch { }
            throw new TimeoutException("LAN sertifika kurulumu 2 dakika içinde tamamlanmadı.");
        }

        var output = await outputTask;
        var errorText = await errorTask;
        if (process.ExitCode != 0)
        {
            var details = string.Join(Environment.NewLine, new[] { errorText, output }.Where(value => !string.IsNullOrWhiteSpace(value)));
            throw new InvalidOperationException(string.IsNullOrWhiteSpace(details) ? "Sertifika kurulumu tamamlanamadı." : details.Trim());
        }

        if (!IsLanConfigurationUsable(Path.Combine(_backend.DataDirectory, "lan-config.json")))
            throw new InvalidOperationException("Sertifika komutu tamamlandı ancak LAN yapılandırması veya server.pfx dosyası geçersiz/eksik.");
    }

    private static bool IsLanConfigurationUsable(string configFile)
    {
        try
        {
            if (!File.Exists(configFile)) return false;
            using var document = JsonDocument.Parse(File.ReadAllText(configFile));
            var root = document.RootElement;
            if (!root.TryGetProperty("version", out var version) || version.GetInt32() != 1) return false;
            if (!root.TryGetProperty("ip", out var ipValue) || !System.Net.IPAddress.TryParse(ipValue.GetString(), out var ip) || ip.AddressFamily != System.Net.Sockets.AddressFamily.InterNetwork) return false;
            if (!root.TryGetProperty("pfxPath", out var pfxValue)) return false;
            var pfxPath = pfxValue.GetString();
            if (string.IsNullOrWhiteSpace(pfxPath) || !Path.IsPathFullyQualified(pfxPath) || !File.Exists(pfxPath) || new FileInfo(pfxPath).Length == 0) return false;
            if (!root.TryGetProperty("passphrase", out var passphrase) || string.IsNullOrWhiteSpace(passphrase.GetString())) return false;
            if (!root.TryGetProperty("fingerprint", out var fingerprint) || string.IsNullOrWhiteSpace(fingerprint.GetString())) return false;
            return true;
        }
        catch
        {
            return false;
        }
    }

    private async Task RefreshServerInfoAsync()
    {
        if (!_backend.IsRunning) return;
        try
        {
            using var response = await _localClient.GetAsync("http://127.0.0.1:8788/api/lan-info");
            response.EnsureSuccessStatusCode();
            using var document = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            var root = document.RootElement;
            var addresses = root.GetProperty("addresses");
            ServerAddressText.Text = addresses.GetArrayLength() > 0 ? addresses[0].GetString() ?? "" : "";
            PairingCodeText.Text = root.GetProperty("pairing").GetProperty("code").GetString() ?? "------";
            if (root.TryGetProperty("qrDataUrl", out var qr) && qr.ValueKind == JsonValueKind.String)
                QrImage.Source = DecodeQr(qr.GetString());
            QrPlaceholder.Text = "Telefon kamerasıyla QR kodu tara";
            var devices = new List<PairedDevice>();
            foreach (var device in root.GetProperty("devices").EnumerateArray())
            {
                var created = device.TryGetProperty("createdAt", out var createdAt) ? createdAt.GetString() : null;
                var label = "Eşleştirildi";
                if (DateTime.TryParse(created, out var date)) label = "Eşleştirildi: " + date.ToLocalTime().ToString("g");
                devices.Add(new PairedDevice { Id = device.GetProperty("id").GetString() ?? "", Name = device.GetProperty("name").GetString() ?? "Telefon", CreatedLabel = label });
            }
            DevicesList.ItemsSource = devices;
            DeviceCountText.Text = devices.Count + " cihaz";
            NoDevicesText.Visibility = devices.Count == 0 ? Visibility.Visible : Visibility.Collapsed;
            StatusText.Text = "Çalışıyor · " + devices.Count + " cihaz bağlı";
        }
        catch (Exception error) { FooterStatusText.Text = "Sunucu bilgileri alınamadı: " + error.Message; }
    }

    private static BitmapImage? DecodeQr(string? dataUrl)
    {
        if (string.IsNullOrWhiteSpace(dataUrl)) return null;
        var comma = dataUrl.IndexOf(',');
        if (comma < 0) return null;
        var bytes = Convert.FromBase64String(dataUrl[(comma + 1)..]);
        using var stream = new MemoryStream(bytes);
        var bitmap = new BitmapImage();
        bitmap.BeginInit(); bitmap.CacheOption = BitmapCacheOption.OnLoad; bitmap.StreamSource = stream; bitmap.EndInit(); bitmap.Freeze();
        return bitmap;
    }

    private async void Refresh_Click(object sender, RoutedEventArgs e) => await RefreshServerInfoAsync();
    private void CopyAddress_Click(object sender, RoutedEventArgs e) { if (!string.IsNullOrWhiteSpace(ServerAddressText.Text) && ServerAddressText.Text != "Sunucu kapalı") System.Windows.Clipboard.SetText(ServerAddressText.Text); }
    private void CopyCode_Click(object sender, RoutedEventArgs e) { if (!string.IsNullOrWhiteSpace(PairingCodeText.Text) && PairingCodeText.Text != "------") System.Windows.Clipboard.SetText(PairingCodeText.Text); }

    private async void Revoke_Click(object sender, RoutedEventArgs e)
    {
        if (sender is not System.Windows.Controls.Button button || button.Tag is not string deviceId) return;
        var answer = WpfMessageBox.Show(this, "Bu telefonun eşleşmesi kaldırılacak. Devam edilsin mi?", "Cihazı kaldır", WpfMessageBoxButton.YesNo, WpfMessageBoxImage.Warning);
        if (answer != MessageBoxResult.Yes) return;
        try
        {
            using var response = await _localClient.PostAsJsonAsync("http://127.0.0.1:8788/api/device/revoke", new { deviceId });
            response.EnsureSuccessStatusCode();
            await RefreshServerInfoAsync();
        }
        catch (Exception error) { WpfMessageBox.Show(this, error.Message, "Cihaz kaldırılamadı", WpfMessageBoxButton.OK, WpfMessageBoxImage.Error); }
    }

    private async Task StopServerAsync()
    {
        _refreshTimer.Stop();
        await _backend.StopAsync();
        SetStoppedState();
        FooterStatusText.Text = "Sunucu durduruldu. Telefon bağlantıları kapatıldı.";
    }

    private void SetRunningState()
    {
        StatusDot.Fill = new SolidColorBrush(System.Windows.Media.Color.FromRgb(67, 195, 130));
        StatusText.Text = "Çalışıyor";
        StartButton.IsEnabled = false; StopButton.IsEnabled = true;
        if (_trayIcon is not null) _trayIcon.Text = "PocketPC Server | Çalışıyor";
    }

    private void SetStoppedState()
    {
        StatusDot.Fill = new SolidColorBrush(System.Windows.Media.Color.FromRgb(104, 117, 129));
        StatusText.Text = "Sunucu kapalı";
        StartButton.IsEnabled = true; StopButton.IsEnabled = false;
        ServerAddressText.Text = "Sunucu kapalı"; PairingCodeText.Text = "------"; QrImage.Source = null;
        QrPlaceholder.Text = "Sunucuyu başlatınca QR oluşur"; DevicesList.ItemsSource = null;
        DeviceCountText.Text = "0 cihaz"; NoDevicesText.Visibility = Visibility.Visible;
        if (_trayIcon is not null) _trayIcon.Text = "PocketPC Server | Kapalı";
    }

    private async void Window_Closing(object? sender, CancelEventArgs e)
    {
        if (_isClosing) return;
        e.Cancel = true; _isClosing = true; _refreshTimer.Stop();
        StartButton.IsEnabled = false; StopButton.IsEnabled = false;
        await _backend.DisposeAsync(); _localClient.Dispose();
        if (_trayIcon is not null) { _trayIcon.Visible = false; _trayIcon.Dispose(); _trayIcon = null; }
        Close();
    }

    private sealed class PairedDevice { public string Id { get; init; } = ""; public string Name { get; init; } = ""; public string CreatedLabel { get; init; } = ""; }
}