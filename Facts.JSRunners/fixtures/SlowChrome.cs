// Stand-in Chrome executable that waits SLOW_CHROME_DELAY_MS before starting SLOW_CHROME_TARGET,
// so tests can simulate a machine too busy to start Chrome promptly.
using System;
using System.Diagnostics;
using System.Linq;
using System.Threading;

static class SlowChrome
{
    static int Main(string[] args)
    {
        Thread.Sleep(int.Parse(Environment.GetEnvironmentVariable("SLOW_CHROME_DELAY_MS")));

        var startInfo = new ProcessStartInfo(
            Environment.GetEnvironmentVariable("SLOW_CHROME_TARGET"),
            string.Join(" ", args.Select(Quote)))
        {
            UseShellExecute = false,
            RedirectStandardError = true
        };

        using (var chrome = Process.Start(startInfo))
        {
            // puppeteer reads the DevTools endpoint from stderr.
            chrome.ErrorDataReceived += (sender, e) =>
            {
                if (e.Data != null)
                {
                    Console.Error.WriteLine(e.Data);
                    Console.Error.Flush();
                }
            };
            chrome.BeginErrorReadLine();
            chrome.WaitForExit();
            return chrome.ExitCode;
        }
    }

    static string Quote(string arg)
    {
        return arg.IndexOfAny(new[] { ' ', '"' }) < 0 ? arg : "\"" + arg.Replace("\"", "\\\"") + "\"";
    }
}
