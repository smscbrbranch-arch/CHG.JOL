using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Windows.Forms;
using Microsoft.Win32;

internal static class LedgerLeafLauncher
{
    private static readonly string[] AppFiles = { "index.html", "app.js", "styles.css" };

    [STAThread]
    private static int Main(string[] args)
    {
        string appDirectory;
        try
        {
            appDirectory = ResolveAppDirectory();
            if (args.Length > 0 && args[0].Equals("--check", StringComparison.OrdinalIgnoreCase))
                return FindBrowser() == null || !HasBundledResources() ? 2 : 0;

            string browser = FindBrowser();
            if (browser == null)
            {
                MessageBox.Show("Microsoft Edge or Google Chrome is required to run LedgerLeaf.", "LedgerLeaf",
                    MessageBoxButtons.OK, MessageBoxIcon.Error);
                return 2;
            }

            string indexPath = Path.Combine(appDirectory, "index.html");
            string appUrl = new Uri(indexPath).AbsoluteUri;
            Process.Start(new ProcessStartInfo
            {
                FileName = browser,
                Arguments = "--app=\"" + appUrl + "\"",
                UseShellExecute = false,
                WorkingDirectory = appDirectory
            });
            return 0;
        }
        catch (Exception error)
        {
            MessageBox.Show("LedgerLeaf could not start.\n\n" + error.Message, "LedgerLeaf",
                MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

    private static string ResolveAppDirectory()
    {
        string executableDirectory = AppDomain.CurrentDomain.BaseDirectory;
        bool hasAllFiles = true;
        foreach (string file in AppFiles)
            hasAllFiles &= File.Exists(Path.Combine(executableDirectory, file));

        if (hasAllFiles)
            return executableDirectory;

        string bundledDirectory = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "LedgerLeaf", "Desktop");
        Directory.CreateDirectory(bundledDirectory);
        Assembly assembly = Assembly.GetExecutingAssembly();

        foreach (string file in AppFiles)
        {
            string resourceName = "LedgerLeaf." + file;
            string destination = Path.Combine(bundledDirectory, file);
            using (Stream resource = assembly.GetManifestResourceStream(resourceName))
            {
                if (resource == null)
                    throw new InvalidOperationException("The bundled app file is missing: " + file);

                using (FileStream output = File.Create(destination))
                    resource.CopyTo(output);
            }
        }

        return bundledDirectory;
    }

    private static string FindBrowser()
    {
        string[] candidates =
        {
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
                "Microsoft", "Edge", "Application", "msedge.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
                "Microsoft", "Edge", "Application", "msedge.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
                "Google", "Chrome", "Application", "chrome.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
                "Google", "Chrome", "Application", "chrome.exe")
        };

        foreach (string candidate in candidates)
            if (File.Exists(candidate))
                return candidate;

        string registered = FindRegisteredBrowser(@"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe");
        if (registered != null)
            return registered;
        return FindRegisteredBrowser(@"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe");
    }

    private static bool HasBundledResources()
    {
        Assembly assembly = Assembly.GetExecutingAssembly();
        foreach (string file in AppFiles)
        {
            using (Stream resource = assembly.GetManifestResourceStream("LedgerLeaf." + file))
                if (resource == null || resource.Length == 0)
                    return false;
        }
        return true;
    }

    private static string FindRegisteredBrowser(string keyPath)
    {
        RegistryKey key = Registry.LocalMachine.OpenSubKey(keyPath);
        if (key == null)
            key = Registry.CurrentUser.OpenSubKey(keyPath);
        if (key == null)
            return null;

        using (key)
        {
            string path = key.GetValue(null) as string;
            return !String.IsNullOrEmpty(path) && File.Exists(path) ? path : null;
        }
    }
}
