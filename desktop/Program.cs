using System;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Security.Cryptography;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("Dizgi")]
[assembly: AssemblyDescription("Dizgi LaTeX çalışma alanı")]
[assembly: AssemblyVersion("1.4.0.0")]

internal static class Program
{
    private const string SiteHost = "dizgi.example";
    private static string webViewPath;

    [STAThread]
    private static void Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        try
        {
            string home = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Dizgi");
            string content = Unpack(home);
            webViewPath = Path.Combine(content, "webview");
            AppDomain.CurrentDomain.AssemblyResolve += ResolveWebView;
            OpenWindow(home, content);
        }
        catch (Exception error)
        {
            MessageBox.Show("Dizgi açılamadı: " + error.Message, "Dizgi", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }

    private static string Unpack(string home)
    {
        using (Stream bundle = Assembly.GetExecutingAssembly().GetManifestResourceStream("Dizgi.bundle.zip"))
        using (var sha = SHA256.Create())
        {
            if (bundle == null) throw new InvalidOperationException("Gömülü uygulama paketi bulunamadı.");
            string hash = BitConverter.ToString(sha.ComputeHash(bundle)).Replace("-", "").Substring(0, 20);
            string versions = Path.Combine(home, "runtime");
            string target = Path.Combine(versions, hash);
            if (Directory.Exists(target)) return target;
            Directory.CreateDirectory(versions);
            string stage = Path.Combine(versions, ".unpack-" + Guid.NewGuid().ToString("N"));
            bundle.Position = 0;
            try
            {
                using (var archive = new ZipArchive(bundle, ZipArchiveMode.Read))
                    archive.ExtractToDirectory(stage);
                try { Directory.Move(stage, target); }
                catch (IOException) { if (!Directory.Exists(target)) throw; }
            }
            finally
            {
                if (Directory.Exists(stage)) Directory.Delete(stage, true);
            }
            return target;
        }
    }

    private static Assembly ResolveWebView(object sender, ResolveEventArgs args)
    {
        string name = new AssemblyName(args.Name).Name;
        if (name != "Microsoft.Web.WebView2.Core" && name != "Microsoft.Web.WebView2.WinForms") return null;
        return Assembly.LoadFrom(Path.Combine(webViewPath, name + ".dll"));
    }

    [MethodImpl(MethodImplOptions.NoInlining)]
    private static void OpenWindow(string home, string content)
    {
        CoreWebView2Environment.SetLoaderDllFolderPath(webViewPath);
        using (var iconData = Assembly.GetExecutingAssembly().GetManifestResourceStream("Dizgi.ico"))
        using (var icon = new Icon(iconData))
        using (var form = new Form())
        using (var view = new WebView2())
        {
            form.Text = "Dizgi — LaTeX çalışma alanı";
            form.Icon = icon;
            form.StartPosition = FormStartPosition.CenterScreen;
            form.AutoScaleDimensions = new SizeF(96F, 96F);
            form.AutoScaleMode = AutoScaleMode.Dpi;
            form.Size = new Size(1320, 870);
            form.MinimumSize = new Size(400, 440);
            form.Load += delegate
            {
                var workArea = Screen.FromControl(form).WorkingArea;
                form.Size = new Size(Math.Min(form.Width, workArea.Width), Math.Min(form.Height, workArea.Height));
            };
            view.Dock = DockStyle.Fill;
            form.Controls.Add(view);
            form.Shown += async delegate
            {
                try
                {
                    await Initialize(view, home, content);
                }
                catch (WebView2RuntimeNotFoundException)
                {
                    MessageBox.Show(form, "Microsoft Edge WebView2 Runtime gerekli. Microsoft'un resmi WebView2 Runtime kurulumunu kullanın.",
                        "Dizgi", MessageBoxButtons.OK, MessageBoxIcon.Error);
                    form.Close();
                }
                catch (Exception error)
                {
                    MessageBox.Show(form, "Dizgi açılamadı: " + error.Message,
                        "Dizgi", MessageBoxButtons.OK, MessageBoxIcon.Error);
                    form.Close();
                }
            };
            Application.Run(form);
        }
    }

    private static bool IsSite(string url)
    {
        Uri uri;
        return Uri.TryCreate(url, UriKind.Absolute, out uri) && uri.Scheme == "https" &&
            uri.Host == SiteHost && uri.IsDefaultPort && String.IsNullOrEmpty(uri.UserInfo);
    }

    private static async Task Initialize(WebView2 view, string home, string content)
    {
        var environment = await CoreWebView2Environment.CreateAsync(null, Path.Combine(home, "profile"));
        await view.EnsureCoreWebView2Async(environment);
        var core = view.CoreWebView2;
        core.SetVirtualHostNameToFolderMapping(SiteHost, Path.Combine(content, "site"), CoreWebView2HostResourceAccessKind.DenyCors);
        core.Settings.AreHostObjectsAllowed = false;
        core.Settings.IsWebMessageEnabled = false;
        core.Settings.IsPasswordAutosaveEnabled = false;
        core.Settings.IsGeneralAutofillEnabled = false;
        core.DocumentTitleChanged += delegate { if (view.FindForm() != null) view.FindForm().Text = core.DocumentTitle; };
        core.NavigationStarting += delegate(object sender, CoreWebView2NavigationStartingEventArgs args)
        {
            if (!IsSite(args.Uri)) args.Cancel = true;
        };
        core.NewWindowRequested += delegate(object sender, CoreWebView2NewWindowRequestedEventArgs args)
        {
            args.Handled = true;
            if (!args.IsUserInitiated) return;
            if (IsSite(args.Uri)) core.Navigate(args.Uri);
        };
        core.Navigate("https://" + SiteHost + "/index.html");
    }
}
