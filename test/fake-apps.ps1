# Stand-in windows for testing helper.ps1. Invented text only. Used by test/helper.ps1.
# Opens a window built like MediFilm's report window, one with two boxes and a password box, and a WPF window.
# Commands on stdin: "type NAME text", "clear NAME", "enable NAME 0|1", "limit NAME n", "focus NAME", "show NAME 0|1", "copy text", "hang ms", "quit".
param([switch]$Demo, [switch]$Hidden)
Add-Type -ReferencedAssemblies System.Windows.Forms, PresentationFramework, PresentationCore, WindowsBase, System.Xaml -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using WF = System.Windows.Forms;

public static class FakeApps {
  delegate IntPtr Proc(IntPtr h, uint m, IntPtr w, IntPtr l);
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Ansi)] struct WNDCLASSEX { public int size, style; public IntPtr proc; public int cls, wnd; public IntPtr inst, icon, cursor, back; public IntPtr menu, name, small; }
  [DllImport("user32.dll", CharSet = CharSet.Ansi)] static extern ushort RegisterClassExA(ref WNDCLASSEX c);
  [DllImport("user32.dll", CharSet = CharSet.Ansi)] static extern bool GetClassInfoExA(IntPtr i, string n, ref WNDCLASSEX c);
  [DllImport("user32.dll", CharSet = CharSet.Ansi)] static extern IntPtr CreateWindowExA(int ex, string c, string t, int s, int x, int y, int w, int h, IntPtr p, IntPtr m, IntPtr i, IntPtr l);
  [DllImport("user32.dll")] static extern IntPtr DefWindowProcA(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessageW(IntPtr h, uint m, IntPtr w, string l);
  [DllImport("user32.dll")] static extern IntPtr SendMessageW(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnableWindow(IntPtr h, bool on);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int n);
  [DllImport("user32.dll")] static extern IntPtr SetFocus(IntPtr h);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint f);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool on);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  static readonly Proc Wnd = delegate (IntPtr h, uint m, IntPtr w, IntPtr l) {
    if (m == 0x0111 && ((w.ToInt64() >> 16) & 0xFFFF) == 0x300) {
      changes++; // EN_CHANGE: how a program learns that its text changed
      if (delay) { delay = false; Thread.Sleep(5400); }
      if (retitle) SetWindowTextA(h, "Report * " + changes); // many programs mark a changed document in the title
      if (upper && GetWindowTextLengthA(l) > 0) { upper = false; StringBuilder s = new StringBuilder(4000); SendMessageA(l, 0x0D, (IntPtr)4000, s); SendMessageW(l, 0x0C, IntPtr.Zero, s.ToString().ToUpper()); }
      if (lockAgain) { lockAgain = false; EnableWindow(l, false); EnableWindow(l, true); }
    }
    return DefWindowProcA(h, m, w, l);
  };
  static int changes;
  static bool lockAgain, retitle, upper, delay;
  [DllImport("user32.dll", CharSet = CharSet.Ansi)] static extern bool SetWindowTextA(IntPtr h, string s);
  [DllImport("user32.dll", CharSet = CharSet.Ansi)] static extern IntPtr SendMessageA(IntPtr h, uint m, IntPtr w, StringBuilder l);
  [DllImport("user32.dll")] static extern int GetWindowTextLengthA(IntPtr h);
  [DllImport("user32.dll")] static extern int SetWindowLongW(IntPtr h, int i, int v);
  static readonly Dictionary<string, IntPtr> Boxes = new Dictionary<string, IntPtr>();
  static System.Windows.Controls.TextBox wpf; static System.Windows.Controls.PasswordBox secret; static System.Windows.Window window;

  static void Class(string name, string from) {
    WNDCLASSEX c = new WNDCLASSEX(); c.size = Marshal.SizeOf(typeof(WNDCLASSEX));
    if (from != null) GetClassInfoExA(IntPtr.Zero, from, ref c); else { c.proc = Marshal.GetFunctionPointerForDelegate(Wnd); c.back = (IntPtr)6; }
    c.size = Marshal.SizeOf(typeof(WNDCLASSEX)); c.name = Marshal.StringToHGlobalAnsi(name); c.menu = IntPtr.Zero; c.inst = Marshal.GetHINSTANCE(typeof(FakeApps).Module); RegisterClassExA(ref c);
  }
  static IntPtr Make(string c, string t, int s, int x, int y, int w, int h, IntPtr p) { return CreateWindowExA(0, c, t, s, x, y, w, h, p, IntPtr.Zero, Marshal.GetHINSTANCE(typeof(FakeApps).Module), IntPtr.Zero); }
  static void Front(IntPtr h) {
    uint mine = GetCurrentThreadId(), other = GetWindowThreadProcessId(GetForegroundWindow(), IntPtr.Zero);
    if (other != 0 && other != mine) AttachThreadInput(mine, other, true);
    SetForegroundWindow(GetAncestor(h, 2)); SetFocus(h);
    if (other != 0 && other != mine) AttachThreadInput(mine, other, false);
  }
  static void Do(string line) {
    while (line.Length > 0 && !(line[0] >= 'a' && line[0] <= 'z')) line = line.Substring(1); // byte order mark
    line = System.Text.RegularExpressions.Regex.Replace(line, @"\\u([0-9a-f]{4})", delegate (System.Text.RegularExpressions.Match m) { return ((char)Convert.ToInt32(m.Groups[1].Value, 16)).ToString(); });
    string[] a = line.Split(new char[] { ' ' }, 3); string name = a.Length > 1 ? a[1] : "", rest = a.Length > 2 ? a[2].Replace("\\n", "\r\n") : "";
    IntPtr h; Boxes.TryGetValue(name, out h);
    if (a[0] == "quit") WF.Application.ExitThread();
    else if (a[0] == "thread") { Console.Out.WriteLine(GetCurrentThreadId()); Console.Out.Flush(); return; }
    else if (a[0] == "lockagain") lockAgain = true;
    else if (a[0] == "retitle") retitle = rest == "1";
    else if (a[0] == "delay") delay = true;
    else if (a[0] == "upper") upper = true;
    else if (a[0] == "handleid") SetWindowLongW(h, -12, h.ToInt32()); // as Delphi and .NET do
    else if (a[0] == "duplicate") {
      System.Windows.Window more = new System.Windows.Window { Title = "Another", Left = -8000, Top = 200, Width = 500, Height = 300, ShowActivated = false };
      more.Content = new System.Windows.Controls.TextBox { Name = "report" }; more.Show();
    }
    else if (a[0] == "another") {
      IntPtr top = Make("TFormTexteRadiologiste", "Second", 0x00CF0000, -8000, 60, 620, 420, IntPtr.Zero);
      Boxes["other"] = Make("TMemo", "Other exam", 0x50801044, 10, 10, 580, 350, top); ShowWindow(top, 4);
    }
    else if (a[0] == "replace" && h != IntPtr.Zero) { SendMessageW(h, 0x0C, IntPtr.Zero, ""); SendMessageW(h, 0x0C, IntPtr.Zero, rest); }
    else if (a[0] == "parent") EnableWindow(GetAncestor(h, 2), rest == "1");
    else if (a[0] == "hang") { Console.Out.WriteLine("ok"); Console.Out.Flush(); Thread.Sleep(int.Parse(name)); return; }
    else if (a[0] == "copy") WF.Clipboard.SetText(line.Substring(5));
    else if (name == "wpf") {
      if (a[0] == "replace") { wpf.Clear(); wpf.AppendText(rest); }
      if (a[0] == "type") wpf.AppendText(rest); else if (a[0] == "clear") wpf.Clear(); else if (a[0] == "focus") { window.Activate(); Front(new System.Windows.Interop.WindowInteropHelper(window).Handle); wpf.Focus(); }
    } else if (name == "wpfsecret") { if (a[0] == "focus") { window.Activate(); Front(new System.Windows.Interop.WindowInteropHelper(window).Handle); secret.Focus(); } }
    else if (a[0] == "type") { SendMessageW(h, 0xB1, (IntPtr)0x7fffffff, (IntPtr)0x7fffffff); SendMessageW(h, 0xC2, IntPtr.Zero, rest); }
    else if (a[0] == "clear") SendMessageW(h, 0x0C, IntPtr.Zero, "");
    else if (a[0] == "enable") EnableWindow(h, rest == "1");
    else if (a[0] == "limit") SendMessageW(h, 0xC5, (IntPtr)int.Parse(rest), IntPtr.Zero);
    else if (a[0] == "focus") Front(h);
    else if (a[0] == "show") ShowWindow(GetAncestor(h, 2), rest == "1" ? 4 : 0);
    else if (a[0] == "changes") { Console.Out.WriteLine("ok " + changes); Console.Out.Flush(); return; }
    Console.Out.WriteLine("ok"); Console.Out.Flush();
  }
  public static void Run(bool demo, bool hidden) {
    int away = hidden ? -8000 : 0; // outside the screen, so that testing never gets in the way of work on this computer
    Class("TFormTexteRadiologiste", null); Class("FakeTwoBoxes", null); Class("TMemo", "EDIT");
    const int Top = 0x00CF0000, Child = 0x50801000 | 0x4 | 0x40; // multiline
    IntPtr one = Make("TFormTexteRadiologiste", "Texte radiologiste", Top, 60 + away, 60, 620, 420, IntPtr.Zero);
    Boxes["memo"] = Make("TMemo", "", Child, 10, 10, 580, 350, one);
    ShowWindow(one, 4);
    if (!demo) {
      IntPtr two = Make("FakeTwoBoxes", "Two boxes", Top, 120 + away, 120, 620, 460, IntPtr.Zero);
      Boxes["first"] = Make("EDIT", "", Child, 10, 10, 580, 120, two); Boxes["second"] = Make("EDIT", "", Child, 10, 140, 580, 120, two);
      Boxes["password"] = Make("EDIT", "", 0x50800000 | 0x20, 10, 270, 200, 24, two); Boxes["readonly"] = Make("EDIT", "", Child | 0x800, 10, 300, 580, 60, two);
      ShowWindow(two, 4);
      window = new System.Windows.Window { Title = "WPF", Left = 200 + away, Top = 200, Width = 500, Height = 300, ShowActivated = false };
      wpf = new System.Windows.Controls.TextBox { AcceptsReturn = true, Height = 180, Name = "report" }; secret = new System.Windows.Controls.PasswordBox();
      System.Windows.Controls.StackPanel panel = new System.Windows.Controls.StackPanel(); panel.Children.Add(wpf); panel.Children.Add(secret); window.Content = panel; window.Show();
    }
    Queue<string> lines = new Queue<string>(); bool ended = false;
    Thread t = new Thread(delegate () { string s; while ((s = Console.In.ReadLine()) != null) lock (lines) lines.Enqueue(s); ended = true; }); t.IsBackground = true;
    if (!demo) t.Start();
    WF.Timer timer = new WF.Timer(); timer.Interval = 20;
    timer.Tick += delegate {
      while (true) { string s = null; lock (lines) if (lines.Count > 0) s = lines.Dequeue(); if (s == null) break; try { Do(s); } catch (Exception e) { Console.Out.WriteLine("error " + e.Message); Console.Out.Flush(); } }
      if (ended) WF.Application.ExitThread();
    };
    timer.Start(); if (!demo) { Console.Out.WriteLine("ready"); Console.Out.Flush(); }
    WF.Application.Run();
  }
}
'@
[FakeApps]::Run($Demo.IsPresent, $Hidden.IsPresent)
