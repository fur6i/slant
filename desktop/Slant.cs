using System;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("Slant")]
[assembly: AssemblyProduct("Slant")]
[assembly: AssemblyCopyright("Copyright © 2026 fur6i")]

internal static class Slant
{
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr FindWindow(string className, string windowName);

    [DllImport("user32.dll")]
    private static extern bool SetForegroundWindow(IntPtr handle);

    [DllImport("user32.dll")]
    private static extern bool IsIconic(IntPtr handle);

    [DllImport("user32.dll")]
    private static extern bool ShowWindow(IntPtr handle, int command);

    [STAThread]
    private static void Main()
    {
        var overridePath = Environment.GetEnvironmentVariable("PAPERTRAIL_DATA_DIR");
        // Keep the original profile directory and mutex so upgrades see the same local library.
        var profile = String.IsNullOrWhiteSpace(overridePath)
            ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Papertrail", "Profile")
            : Path.GetFullPath(overridePath);
        var instance = "Local\\PapertrailDesktop";
        var windowTitle = "Slant";
        if (!String.IsNullOrWhiteSpace(overridePath))
        {
            using (var sha = SHA256.Create())
                instance += "." + BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(profile.ToUpperInvariant())));
            windowTitle = "Slant (test profile)";
        }
        using (var mutex = new Mutex(false, instance))
        {
            bool ownsMutex;
            try { ownsMutex = mutex.WaitOne(0); }
            catch (AbandonedMutexException) { ownsMutex = true; }
            if (!ownsMutex)
            {
                var existing = FindWindow(null, windowTitle);
                if (existing == IntPtr.Zero && String.IsNullOrWhiteSpace(overridePath))
                {
                    existing = FindWindow(null, "Margine");
                    if (existing == IntPtr.Zero) existing = FindWindow(null, "Papertrail");
                }
                if (existing != IntPtr.Zero)
                {
                    if (IsIconic(existing)) ShowWindow(existing, 9);
                    SetForegroundWindow(existing);
                }
                return;
            }
            try
            {
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                using (var window = new SlantWindow(profile) { Text = windowTitle }) Application.Run(window);
            }
            finally { mutex.ReleaseMutex(); }
        }
    }
}

internal sealed class SlantWindow : Form
{
    // The local WebView origin is also the IndexedDB and preferences namespace.
    private const string AssetHost = "papertrail.local";
    private readonly string profile;
    private readonly WebView2 editor;
    private bool editorReady;
    private bool closeApproved;
    private TaskCompletionSource<bool> closeRequest;

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr handle, int attribute, ref int value, int size);

    public SlantWindow(string profilePath)
    {
        profile = profilePath;
        Text = "Slant";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(1300, 840);
        MinimumSize = new Size(510, 400);
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Color.White;
        editor = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.White };
        Controls.Add(editor);
    }

    protected override async void OnShown(EventArgs args)
    {
        base.OnShown(args);
        try
        {
            var assets = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "app");
            if (!File.Exists(Path.Combine(assets, "index.html"))) throw new FileNotFoundException("The Slant app folder is missing.");
            var environment = await CoreWebView2Environment.CreateAsync(null, profile);
            await editor.EnsureCoreWebView2Async(environment);
            var core = editor.CoreWebView2;
            core.SetVirtualHostNameToFolderMapping(AssetHost, assets, CoreWebView2HostResourceAccessKind.DenyCors);
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.AreBrowserAcceleratorKeysEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.IsZoomControlEnabled = false;
            core.Settings.IsWebMessageEnabled = true;
            core.Settings.IsBuiltInErrorPageEnabled = false;
            core.NavigationStarting += delegate(object sender, CoreWebView2NavigationStartingEventArgs navigation)
            {
                if (!IsLocalAsset(navigation.Uri)) navigation.Cancel = true;
            };
            core.NewWindowRequested += delegate(object sender, CoreWebView2NewWindowRequestedEventArgs window) { window.Handled = true; };
            core.PermissionRequested += delegate(object sender, CoreWebView2PermissionRequestedEventArgs permission)
            {
                permission.State = CoreWebView2PermissionState.Deny;
            };
            core.DownloadStarting += SaveExport;
            core.WebMessageReceived += ReceiveEditorMessage;
            core.Navigate("https://" + AssetHost + "/index.html");
        }
        catch (WebView2RuntimeNotFoundException)
        {
            ShowStartupError("Install the Microsoft Edge WebView2 Runtime and reopen Slant.");
        }
        catch (Exception error)
        {
            ShowStartupError(error.Message);
        }
    }

    protected override async void OnFormClosing(FormClosingEventArgs args)
    {
        base.OnFormClosing(args);
        if (args.Cancel || closeApproved || !editorReady) return;
        args.Cancel = true;
        if (closeRequest != null) return;

        var request = new TaskCompletionSource<bool>();
        closeRequest = request;
        var saved = false;
        try
        {
            editor.CoreWebView2.PostWebMessageAsString("flush-save");
            var completed = await Task.WhenAny(request.Task, Task.Delay(6000));
            saved = completed == request.Task && request.Task.Result;
        }
        catch (InvalidOperationException) { }
        finally { closeRequest = null; }
        if (IsDisposed) return;
        if (!saved && MessageBox.Show(this, "Slant could not finish saving your edits. Close anyway?", "Slant",
            MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) != DialogResult.Yes) return;
        closeApproved = true;
        BeginInvoke(new Action(Close));
    }

    private void ReceiveEditorMessage(object sender, CoreWebView2WebMessageReceivedEventArgs message)
    {
        if (!IsLocalAsset(message.Source) || new Uri(message.Source).AbsolutePath != "/index.html") return;
        var value = message.WebMessageAsJson;
        if (value == "\"editor-ready\"") { editorReady = true; return; }
        if (value == "\"save-complete\"" || value == "\"save-incomplete\"")
        {
            if (closeRequest != null) closeRequest.TrySetResult(value == "\"save-complete\"");
            return;
        }
        if (value != "\"appearance:dark\"" && value != "\"appearance:light\"") return;
        var dark = value == "\"appearance:dark\"";
        var darkFlag = dark ? 1 : 0;
        var background = dark ? Color.FromArgb(34, 34, 33) : Color.FromArgb(245, 242, 235);
        BackColor = background;
        editor.DefaultBackgroundColor = background;
        if (SystemInformation.HighContrast) return;
        DwmSetWindowAttribute(Handle, 20, ref darkFlag, sizeof(int));
        var caption = dark ? ColorTranslator.ToWin32(background) : unchecked((int)0xffffffff);
        var text = dark ? ColorTranslator.ToWin32(Color.FromArgb(242, 235, 225)) : unchecked((int)0xffffffff);
        DwmSetWindowAttribute(Handle, 35, ref caption, sizeof(int));
        DwmSetWindowAttribute(Handle, 36, ref text, sizeof(int));
    }

    private static bool IsLocalAsset(string address)
    {
        Uri uri;
        return Uri.TryCreate(address, UriKind.Absolute, out uri) && uri.Scheme == "https" && uri.Host == AssetHost && uri.IsDefaultPort;
    }

    private void ShowStartupError(string message)
    {
        MessageBox.Show(this, message, "Slant could not start", MessageBoxButtons.OK, MessageBoxIcon.Error);
        Close();
    }

    private void SaveExport(object sender, CoreWebView2DownloadStartingEventArgs download)
    {
        download.Handled = true;
        var deferral = download.GetDeferral();
        BeginInvoke(new Action(delegate
        {
            try
            {
                using (var picker = new SaveFileDialog())
                {
                    picker.Title = "Export from Slant";
                    picker.FileName = Path.GetFileName(download.ResultFilePath);
                    picker.DefaultExt = Path.GetExtension(picker.FileName).TrimStart('.');
                    picker.AddExtension = true;
                    picker.OverwritePrompt = true;
                    if (picker.ShowDialog(this) == DialogResult.OK) download.ResultFilePath = picker.FileName;
                    else download.Cancel = true;
                }
            }
            finally { deferral.Complete(); }
        }));
    }
}
