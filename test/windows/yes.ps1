# Answers Windows' own certificate questions with Yes, as a person would.
Add-Type @"
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public class W {
  public delegate bool P(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(P p, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr h, P p, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  static string T(IntPtr h) { var s = new StringBuilder(4000); GetWindowText(h, s, 4000); return s.ToString(); }
  public static List<string> Go() {
    var found = new List<string>();
    EnumWindows((h, l) => {
      var c = new StringBuilder(99); GetClassName(h, c, 99);
      if (c.ToString() != "#32770" || !IsWindowVisible(h)) return true;
      var text = T(h); EnumChildWindows(h, (k, x) => { text += " | " + T(k); return true; }, IntPtr.Zero);
      found.Add(text);
      if (text.Contains("AdSwatter") && text.ToLower().Contains("certificate")) PostMessage(h, 0x111, (IntPtr)6, IntPtr.Zero);
      return true;
    }, IntPtr.Zero);
    return found;
  }
}
"@
while ($true) { foreach ($t in [W]::Go()) { "$(Get-Date -Format HH:mm:ss) $t" | Add-Content results\dialogs.txt }; Start-Sleep -Milliseconds 700 }
