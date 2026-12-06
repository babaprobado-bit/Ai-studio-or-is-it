using System.Diagnostics;
using System.IO;
using System.Windows;
using System.Windows.Media;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;

namespace PocketPCAI.Windows;

internal sealed class AiStudioWindow : Window
{
    private readonly WebView2 _browser = new();
    private readonly string _dist;
    private bool _initialized;
    private bool _withPocketPc;

    public AiStudioWindow(bool withPocketPc)
    {
        _withPocketPc = withPocketPc;
        Title = "AI Studio";
        Width = 1480;
        Height = 940;
        MinWidth = 980;
        MinHeight = 680;
        WindowStartupLocation = WindowStartupLocation.CenterScreen;
        Background = new SolidColorBrush(System.Windows.Media.Color.FromRgb(10, 15, 29));
        Content = _browser;
        _dist = Path.Combine(AppContext.BaseDirectory, "AI-Studio", "dist");
        Loaded += async (_, _) => await InitializeAsync();
    }

    public void NavigateMode(bool withPocketPc)
    {
        _withPocketPc = withPocketPc;
        if (_initialized) _browser.Source = BuildUri();
    }

    private Uri BuildUri() => new("https://localhost/index.html?desktop=1" + (_withPocketPc ? "&pocketpc=1" : ""));

    private async Task InitializeAsync()
    {
        if (_initialized) return;
        try
        {
            if (!File.Exists(Path.Combine(_dist, "index.html")))
                throw new DirectoryNotFoundException("AI Studio web dosyaları Windows paketinde bulunamadı.");
            var profile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "PocketPC AI", "WebView2");
            Directory.CreateDirectory(profile);
            var environment = await CoreWebView2Environment.CreateAsync(userDataFolder: profile);
            await _browser.EnsureCoreWebView2Async(environment);
            _browser.CoreWebView2.SetVirtualHostNameToFolderMapping("localhost", _dist, CoreWebView2HostResourceAccessKind.Allow);
            _browser.CoreWebView2.Settings.IsStatusBarEnabled = false;
            _browser.CoreWebView2.Settings.AreDefaultContextMenusEnabled = true;
            _browser.CoreWebView2.Settings.IsZoomControlEnabled = true;
            _browser.CoreWebView2.NavigationStarting += (_, args) =>
            {
                if (!Uri.TryCreate(args.Uri, UriKind.Absolute, out var uri) || !uri.Host.Equals("localhost", StringComparison.OrdinalIgnoreCase))
                {
                    args.Cancel = true;
                    if (Uri.TryCreate(args.Uri, UriKind.Absolute, out uri) && uri.Scheme is "https" or "http")
                        Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true });
                }
            };
            _browser.Source = BuildUri();
            _initialized = true;
        }
        catch (Exception error)
        {
            System.Windows.MessageBox.Show(this, "AI Studio açılamadı: " + error.Message + "\nMicrosoft Edge WebView2 Runtime kurulu olmalı.", "AI Studio", MessageBoxButton.OK, MessageBoxImage.Error);
            Close();
        }
    }
}
