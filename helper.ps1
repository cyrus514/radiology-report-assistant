# Lets the installed side window read and fill one text box in another program.
# The page starts it and talks to it in JSON lines over stdin and stdout. It ends when stdin closes.
#
# In:  {id, cmd: "apps"}                         lists open programs (never window titles, they can name a patient)
#      {id, cmd: "pick", process}                reports the text box the doctor clicks, as "candidate" events
#      {id, cmd: "watch", process, box}          reports that box, as "text" events. Without a box it uses a known program's box
#      {id, cmd: "check", key, version, expect}  checks the dictation again before sending it
#      {id, cmd: "insert", key, version, deadline, expect, text}   replaces only the approved revision
#      {id, cmd: "voice"}                        opens Windows voice typing (Windows+H) where the cursor is, in the side window
#      {id, cmd: "stop"}                         stops watching and picking
#
# Keep this file in plain ASCII. build.ps1 copies it to data/helper.json for the page.
param([uint32]$OnlyThread = 0)
Add-Type -ReferencedAssemblies UIAutomationClient, UIAutomationTypes, WindowsBase, System.Windows.Forms, System.Drawing, System.Web.Extensions -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Automation;
using System.Windows.Forms;

namespace RRW {
  using Map = Dictionary<string, object>;

  static class Win {
    public delegate bool Each(IntPtr h, IntPtr l);
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
    [StructLayout(LayoutKind.Sequential)] public struct GUI { public int size, flags; public IntPtr active, focus, capture, menu, move, caret; public RECT rect; }
    public static uint OnlyThread;
    [DllImport("user32.dll", EntryPoint = "EnumWindows")] static extern bool AllWindows(Each f, IntPtr l);
    [DllImport("user32.dll")] static extern bool EnumThreadWindows(uint thread, Each f, IntPtr l);
    public static bool EnumWindows(Each f, IntPtr l) { return OnlyThread == 0 ? AllWindows(f, l) : EnumThreadWindows(OnlyThread, f, l); }
    public delegate void Change(IntPtr hook, uint kind, IntPtr h, int obj, int child, uint thread, uint time);
    [DllImport("user32.dll")] public static extern IntPtr SetWinEventHook(uint min, uint max, IntPtr module, Change callback, uint pid, uint thread, uint flags);
    [DllImport("user32.dll")] public static extern bool UnhookWinEvent(IntPtr hook);
    [DllImport("user32.dll")] public static extern int GetDlgCtrlID(IntPtr h);
    [DllImport("user32.dll")] public static extern IntPtr GetParent(IntPtr h);
    [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr h, Each f, IntPtr l);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassNameW(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] public static extern int GetWindowTextLengthW(IntPtr h);
    [DllImport("user32.dll")] public static extern int GetWindowLongW(IntPtr h, int i);
    [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr h);
    [DllImport("user32.dll")] public static extern bool IsWindowUnicode(IntPtr h);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint f);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] public static extern bool GetGUIThreadInfo(uint tid, ref GUI g);
    [DllImport("user32.dll")] public static extern uint GetClipboardSequenceNumber();
    [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int n);
    [DllImport("user32.dll", SetLastError = true)] public static extern IntPtr SendMessageTimeoutW(IntPtr h, uint m, IntPtr w, IntPtr l, uint f, uint t, out IntPtr r);
    [DllImport("user32.dll", EntryPoint = "SendMessageTimeoutW")] public static extern IntPtr Selection(IntPtr h, uint m, out int first, out int end, uint f, uint t, out IntPtr r);
    [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode, ExactSpelling = true, EntryPoint = "SendMessageTimeoutW")] public static extern IntPtr SendText(IntPtr h, uint m, IntPtr w, string l, uint f, uint t, out IntPtr r);
    public static string Class(IntPtr h) { StringBuilder s = new StringBuilder(260); GetClassNameW(h, s, 260); return s.ToString(); }
    public static uint Pid(IntPtr h) { uint p; GetWindowThreadProcessId(h, out p); return p; }
  }

  class Box { public string Level = "", Window = "", Class = "", Id = ""; public int Index, Count; }
  class Reading { public string State = "missing", Key = "", Text = ""; }

  /* A frame around the chosen box. It ignores the mouse and never takes the keyboard. */
  class Frame : Form {
    Frame(Rectangle r) {
      FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; TopMost = true; StartPosition = FormStartPosition.Manual;
      BackColor = Color.FromArgb(10, 106, 126); Bounds = r;
      Region hole = new Region(new Rectangle(0, 0, r.Width, r.Height)); hole.Exclude(new Rectangle(4, 4, r.Width - 8, r.Height - 8)); Region = hole;
      System.Windows.Forms.Timer t = new System.Windows.Forms.Timer(); t.Interval = 2500; t.Tick += delegate { Close(); }; FormClosed += delegate { t.Dispose(); }; t.Start();
    }
    protected override bool ShowWithoutActivation { get { return true; } }
    protected override CreateParams CreateParams { get { CreateParams p = base.CreateParams; p.ExStyle |= 0x08000000 | 0x20 | 0x80; return p; } }
    public static void Around(Rectangle r) {
      if (r.Width < 20 || r.Height < 12) return;
      Thread t = new Thread(delegate () { try { Application.Run(new Frame(r)); } catch { } });
      t.SetApartmentState(ApartmentState.STA); t.IsBackground = true; t.Start();
    }
  }

  public static class Helper {
    const uint HUNG = 2 | 1; // give up on a program that does not respond
    static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 50000000 };
    static readonly Queue<string> Lines = new Queue<string>();
    static volatile bool ended;
    static object watch;
    static int version, lifetime;
    static bool remembered, ambiguous;
    static IntPtr pinned, root, hook;
    static string picked = "";
    static string process = "", mode = "", sent = "";
    static Box box;
    static IntPtr last = IntPtr.Zero;
    static AutomationElement element;
    static AutomationElement listening;
    static string elementKey = "";
    static DateTime searched = DateTime.MinValue;
    static uint clip;
    static int silent;

    /* Programs whose dictation box is known, so the doctor does not have to show it. */
    static Box Known(string name) {
      if (name.Equals("medifilm", StringComparison.OrdinalIgnoreCase)) return new Box { Level = "direct", Window = "TFormTexteRadiologiste", Class = "TMemo" };
      return null;
    }

    static void Send(Map o) {
      StringBuilder s = new StringBuilder();
      foreach (char c in Json.Serialize(o)) { if (c > 126) s.Append("\\u").Append(((int)c).ToString("x4")); else s.Append(c); }
      lock (Lines) { Console.Out.WriteLine(s.ToString()); Console.Out.Flush(); }
    }
    static Map Reply(object id, bool ok) { Map m = new Map(); m["id"] = id; m["ok"] = ok; return m; }
    static void Fail(object id, string reason) { Map m = Reply(id, false); m["reason"] = reason; Send(m); }
    static string Str(Map m, string k) { object v; return m.TryGetValue(k, out v) && v != null ? v.ToString() : ""; }
    static string Unix(string s) { return (s ?? "").Replace("\r\n", "\n").Replace('\r', '\n'); }

    static string NameOf(uint pid) { try { using (Process p = Process.GetProcessById((int)pid)) return p.ProcessName; } catch { return ""; } }
    static bool Chosen(uint pid) { return process != "" && NameOf(pid).Equals(process, StringComparison.OrdinalIgnoreCase); }
    /* Store apps draw inside a shared host. The program is the owner of the inner window. */
    static uint Owner(IntPtr h) {
      uint pid = Win.Pid(h), real = pid;
      if (Win.Class(h) == "ApplicationFrameWindow") Win.EnumChildWindows(h, delegate (IntPtr c, IntPtr l) { uint p = Win.Pid(c); if (p != pid) { real = p; return false; } return true; }, IntPtr.Zero);
      return real;
    }
    /* One at a time, so that a program that never answers holds up one thread and not more with every try. */
    static Task busy;
    static T Within<T>(Func<T> f, T fallback) {
      if (busy != null && !busy.IsCompleted) return fallback;
      try { Task<T> t = Task.Run(f); busy = t; return t.Wait(3000) ? t.Result : fallback; } catch { return fallback; }
    }

    /* ---------- list of programs ---------- */
    static readonly Regex Skip = new Regex("^(explorer|claude|applicationframehost|textinputhost|systemsettings|searchhost|shellexperiencehost|startmenuexperiencehost|lockapp|idle|)$", RegexOptions.IgnoreCase);
    static void Apps(object id) {
      Dictionary<string, Map> found = new Dictionary<string, Map>(StringComparer.OrdinalIgnoreCase); List<Map> list = new List<Map>();
      int own; using (Process self = Process.GetCurrentProcess()) own = self.Id;
      Win.EnumWindows(delegate (IntPtr h, IntPtr l) {
        int cloaked = 0;
        if (!Win.IsWindowVisible(h) || Win.GetWindowTextLengthW(h) == 0 || (Win.GetWindowLongW(h, -20) & 0x80) != 0) return true;
        Win.DwmGetWindowAttribute(h, 14, out cloaked, 4); if (cloaked != 0) return true;
        uint pid = Owner(h); if (pid == own) return true;
        string name = NameOf(pid); if (Skip.IsMatch(name) || found.ContainsKey(name)) return true;
        Map m = new Map(); m["process"] = name; m["name"] = name; m["known"] = Known(name) != null;
        try {
          using (Process p = Process.GetProcessById((int)pid)) {
            FileVersionInfo v = p.MainModule.FileVersionInfo;
            string d = (v.FileDescription ?? "").Trim(); if (d == "") d = (v.ProductName ?? "").Trim();
            if (d != "" && Known(name) == null) m["name"] = d;
            using (Icon i = Icon.ExtractAssociatedIcon(p.MainModule.FileName)) using (Bitmap b = i.ToBitmap()) using (MemoryStream s = new MemoryStream()) {
              b.Save(s, System.Drawing.Imaging.ImageFormat.Png); m["icon"] = Convert.ToBase64String(s.ToArray());
            }
          }
        } catch { }
        found[name] = m; list.Add(m); return true;
      }, IntPtr.Zero);
      Map r = Reply(id, true); r["apps"] = list; Send(r);
    }

    /* ---------- ordinary Windows text boxes ---------- */
    static readonly Regex Editable = new Regex("edit|memo|textbox", RegexOptions.IgnoreCase);
    // .NET adds a number to its class names that changes from one computer to the next.
    static string Stable(string c) {
      if (c.StartsWith("HwndWrapper[")) return "HwndWrapper";
      int i = c.IndexOf(".app."); return c.StartsWith("WindowsForms") && i > 0 ? c.Substring(0, i) : c;
    }
    static bool Ask(IntPtr h, uint m, int w, int l, out long r) { IntPtr x; bool ok = Win.SendMessageTimeoutW(h, m, (IntPtr)w, (IntPtr)l, HUNG, 2000, out x) != IntPtr.Zero; r = x.ToInt64(); return ok; }
    static string Protected(IntPtr h) {
      if ((Win.GetWindowLongW(h, -16) & 0x20) != 0) return "secret";
      long c; if (!Ask(h, 0xD2, 0, 0, out c)) return Marshal.GetLastWin32Error() == 5 ? "blocked" : "hung";
      return c == 0 ? "" : "secret";
    }

    static List<IntPtr> Boxes(IntPtr window, string cls) {
      List<IntPtr> all = new List<IntPtr>();
      Win.EnumChildWindows(window, delegate (IntPtr c, IntPtr l) { if (Stable(Win.Class(c)) == cls && Win.Pid(c) == Win.Pid(window)) all.Add(c); return true; }, IntPtr.Zero);
      return all;
    }
    static string DirectKey(IntPtr h) { return "w" + h.ToInt64() + ":" + Win.GetAncestor(h, 2).ToInt64() + ":" + Win.Pid(h); }
    static IntPtr Locate() {
      List<IntPtr> all = new List<IntPtr>(); ambiguous = false; IntPtr shown = IntPtr.Zero;
      Win.EnumWindows(delegate (IntPtr h, IntPtr l) {
        if (!Win.IsWindowVisible(h) || Stable(Win.Class(h)) != box.Window || !Chosen(Win.Pid(h))) return true;
        List<IntPtr> inside = Boxes(h, box.Class);
        // The box the doctor clicked. The next exam can open in a new window, so also look for one like it.
        if (pinned != IntPtr.Zero && inside.Contains(pinned) && Win.IsWindowVisible(pinned)) shown = pinned;
        if (box.Id != "") {
          foreach (IntPtr c in inside) if (Win.GetDlgCtrlID(c).ToString() == box.Id && Win.IsWindowVisible(c)) all.Add(c);
        } else if ((remembered || pinned != IntPtr.Zero || process.Equals("medifilm", StringComparison.OrdinalIgnoreCase)) && inside.Count > 1 && inside.Count != box.Count) ambiguous = true;
        else if (box.Index < inside.Count && Win.IsWindowVisible(inside[box.Index])) all.Add(inside[box.Index]);
        return true;
      }, IntPtr.Zero);
      if (shown != IntPtr.Zero) { ambiguous = false; return shown; }
      ambiguous |= all.Count > 1;
      return !ambiguous && all.Count == 1 ? all[0] : IntPtr.Zero;
    }

    // Window handles and text can both be reused between polls. Watch the selected control
    // and its report window for value, lifetime and state changes. Not for the title: many programs
    // mark a changed document there, and that must not cancel a report.
    static readonly Win.Change Changed = delegate (IntPtr source, uint kind, IntPtr h, int obj, int child, uint thread, uint time) {
      if (source != hook || (h != last && h != root)) return;
      if (obj != 0 && obj != -4) return; // window or client, not the caret
      if (kind == 0x800E) version++;
      else if (kind <= 0x8003 || kind == 0x800A) { lifetime++; version++; }
    };
    static void Follow(IntPtr h) {
      if (last == h && (h == IntPtr.Zero || hook != IntPtr.Zero)) return;
      if (hook != IntPtr.Zero) Win.UnhookWinEvent(hook);
      last = h; hook = root = IntPtr.Zero; version++;
      if (h == IntPtr.Zero) return;
      root = Win.GetAncestor(h, 2);
      uint pid = Win.Pid(h);
      if (pid != 0) hook = Win.SetWinEventHook(0x8001, 0x800E, IntPtr.Zero, Changed, pid, 0, 0);
    }
    static Reading Read(IntPtr h) {
      if (h == IntPtr.Zero || !Win.IsWindowVisible(h)) return new Reading { State = ambiguous ? "ambiguous" : "missing" };
      Reading r = new Reading { Key = DirectKey(h) };
      for (IntPtr p = h; p != IntPtr.Zero; p = Win.GetParent(p)) {
        if (!Win.IsWindowEnabled(p)) { r.State = "disabled"; return r; }
        if (p == root) break;
      }
      if ((Win.GetWindowLongW(h, -16) & 0x800) != 0) { r.State = "readonly"; return r; }
      r.State = Protected(h); if (r.State != "") return r;
      long n; if (!Ask(h, 0x0E, 0, 0, out n)) { r.State = Marshal.GetLastWin32Error() == 5 ? "blocked" : "hung"; return r; }
      if (n < 0 || n > 2000000) { r.State = "toolong"; return r; }
      int size = (int)n + 1024; IntPtr buffer = Marshal.AllocHGlobal(size * 2), got;
      try {
        if (Win.SendMessageTimeoutW(h, 0x0D, (IntPtr)size, buffer, HUNG, 2000, out got) == IntPtr.Zero ||
            got.ToInt64() < 0 || got.ToInt64() >= size - 1 || (n > 0 && got == IntPtr.Zero)) { r.State = "hung"; return r; }
        r.Text = Unix(Marshal.PtrToStringUni(buffer, (int)got.ToInt64())); r.State = "ok"; return r;
      } finally { Marshal.FreeHGlobal(buffer); }
    }

    /* Older programs only hold the characters of the Windows code page. Returns null if one has no safe equivalent. */
    static string Fit(string text, bool unicode) {
      if (unicode) return text;
      Encoding e = Encoding.Default; StringBuilder s = new StringBuilder();
      foreach (char c in text) {
        if (char.IsSurrogate(c)) return null;
        string one = c.ToString();
        if (e.GetString(e.GetBytes(one)) == one) { s.Append(c); continue; }
        switch ((int)c) {
          case 0x2265: s.Append(">="); break;
          case 0x2264: s.Append("<="); break;
          case 0x2192: s.Append("->"); break;
          case 0x2212: case 0x2010: case 0x2011: s.Append('-'); break;
          case 0x202F: case 0x2009: case 0x200A: s.Append(' '); break;
          case 0x200B: case 0xFEFF: break;
          case 0x2248: s.Append('~'); break;
          default:
            StringBuilder plain = new StringBuilder();
            foreach (char d in one.Normalize(NormalizationForm.FormKD)) if (System.Globalization.CharUnicodeInfo.GetUnicodeCategory(d) != System.Globalization.UnicodeCategory.NonSpacingMark) plain.Append(d);
            string p = plain.ToString(); if (p == "" || e.GetString(e.GetBytes(p)) != p) return null;
            s.Append(p); break;
        }
      }
      return s.ToString();
    }

    /* ---------- other programs, through Windows accessibility ---------- */
    static void Listen(AutomationElement e) {
      if (Object.ReferenceEquals(e, listening)) return;
      if (listening != null) {
        listening = null;
        Automation.RemoveAllEventHandlers();
      }
      if (e == null) return;
      Automation.AddAutomationPropertyChangedEventHandler(e, TreeScope.Element,
        delegate (object sender, AutomationPropertyChangedEventArgs args) {
          if (!Object.ReferenceEquals(listening, e)) return;
          if (args.Property != ValuePattern.ValueProperty) Interlocked.Increment(ref lifetime);
          Interlocked.Increment(ref version);
        },
        ValuePattern.ValueProperty, AutomationElement.IsEnabledProperty, AutomationElement.IsOffscreenProperty);
      listening = e;
    }
    static string KeyOf(AutomationElement e) { return "a" + e.Current.ProcessId + ":" + string.Join(".", Array.ConvertAll(e.GetRuntimeId(), delegate (int i) { return i.ToString(); })); }
    static Reading Accessible(AutomationElement e, Box b, string owner, out ValuePattern v) {
        v = null;
        Reading r = new Reading();
        try {
          if (!NameOf((uint)e.Current.ProcessId).Equals(owner, StringComparison.OrdinalIgnoreCase) ||
              e.Current.ControlType != ControlType.Edit || e.Current.AutomationId != b.Id || e.Current.ClassName != b.Class || e.Current.IsOffscreen) return r;
          r.Key = KeyOf(e);
          if (e.Current.IsPassword) { r.State = "secret"; return r; }
          if (!e.Current.IsEnabled) { r.State = "disabled"; return r; }
          object p; if (!e.TryGetCurrentPattern(ValuePattern.Pattern, out p)) return r;
          v = (ValuePattern)p; if (v.Current.IsReadOnly) { r.State = "readonly"; return r; }
          r.Text = Unix(v.Current.Value); r.State = "ok"; return r;
        } catch (ElementNotAvailableException) { return new Reading(); }
    }
    static Reading Read(AutomationElement e) {
      if (e == null) return new Reading();
      Box b = box; string owner = process;
      return Within(delegate { Listen(e); ValuePattern v; return Accessible(e, b, owner, out v); }, new Reading { State = "hung", Key = elementKey });
    }
    static List<IntPtr> Windows() {
      List<IntPtr> all = new List<IntPtr>();
      Win.EnumWindows(delegate (IntPtr h, IntPtr l) { if (Win.IsWindowVisible(h) && (box.Window == "" || Stable(Win.Class(h)) == box.Window) && Chosen(Owner(h))) all.Add(h); return true; }, IntPtr.Zero);
      return all;
    }
    static string searchedWindows = "";
    static AutomationElement Search(List<IntPtr> windows) {
      Box b = box;
      if (b.Id == "") return null; // nothing to know it by: the doctor has to show it again
      return Within(delegate {
        List<Condition> c = new List<Condition> { new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Edit), new PropertyCondition(AutomationElement.ClassNameProperty, b.Class), new PropertyCondition(AutomationElement.AutomationIdProperty, b.Id) };
        AutomationElement only = null;
        foreach (IntPtr h in windows) foreach (AutomationElement e in AutomationElement.FromHandle(h).FindAll(TreeScope.Descendants, new AndCondition(c.ToArray()))) { if (only != null) return null; only = e; }
        return only; // two look the same: the doctor has to show which one
      }, null);
    }

    /* ---------- choosing the box ---------- */
    static void Candidate(Box b, string key, Rectangle r) {
      if (key == sent) return;
      sent = key;
      Map m = new Map(), x = new Map(); x["level"] = b.Level; x["window"] = b.Window; x["class"] = b.Class; x["id"] = b.Id; x["index"] = b.Index; x["count"] = b.Count;
      picked = key;
      m["event"] = "candidate"; m["watch"] = watch; m["key"] = key; m["box"] = x; m["process"] = process; Send(m);
      Frame.Around(r);
    }
    static void Pick() {
      IntPtr front = Win.GetForegroundWindow(); if (front == IntPtr.Zero || !Chosen(Owner(front))) { silent = 0; return; }
      Win.GUI g = new Win.GUI(); g.size = Marshal.SizeOf(typeof(Win.GUI)); uint pid;
      Win.GetGUIThreadInfo(Win.GetWindowThreadProcessId(front, out pid), ref g);
      IntPtr f = g.focus;
      if (f != IntPtr.Zero && Win.GetAncestor(f, 2) == front && Chosen(Win.Pid(f)) && Editable.IsMatch(Win.Class(f))) {
        if (Protected(f) != "") { silent = 0; return; }
        string cls = Stable(Win.Class(f)); Win.RECT r; Win.GetWindowRect(f, out r); silent = 0;
        List<IntPtr> all = Boxes(front, cls); int index = all.IndexOf(f); if (index < 0) return;
        int id = Win.GetDlgCtrlID(f); if (id == f.ToInt32()) id = 0; // Delphi and .NET use the handle, which is new every time
        pinned = f;
        Candidate(new Box { Level = "direct", Window = Stable(Win.Class(front)), Class = cls, Index = index, Count = all.Count, Id = id > 0 ? id.ToString() : "" }, DirectKey(f), Rectangle.FromLTRB(r.L, r.T, r.R, r.B));
        return;
      }
      bool hidden = false; Rectangle where = Rectangle.Empty; Box b = null; string key = ""; AutomationElement e = null;
      bool found = Within(delegate {
        AutomationElement x = AutomationElement.FocusedElement; if (x == null || !Chosen((uint)x.Current.ProcessId)) return false;
        if (x.Current.IsPassword) { hidden = true; return false; }
        object p; if (x.Current.ControlType != ControlType.Edit || !x.TryGetCurrentPattern(ValuePattern.Pattern, out p) || ((ValuePattern)p).Current.IsReadOnly) return false;
        System.Windows.Rect q = x.Current.BoundingRectangle; if (!q.IsEmpty) where = new Rectangle((int)q.X, (int)q.Y, (int)q.Width, (int)q.Height);
        b = new Box { Level = "accessible", Window = Stable(Win.Class(front)), Class = x.Current.ClassName, Id = x.Current.AutomationId }; key = KeyOf(x); e = x; return true;
      }, false);
      if (hidden) { silent = 0; return; }
      if (found && Win.GetForegroundWindow() == front) { silent = 0; element = e; elementKey = key; Candidate(b, key, where); return; }
      // Nothing readable has the cursor, as in Remote Desktop or a whole Word document.
      if (++silent >= 4) Candidate(new Box { Level = "clipboard" }, "clipboard", Rectangle.Empty);
    }

    /* ---------- watching ---------- */
    static Reading Copied() {
      uint now = Win.GetClipboardSequenceNumber(); if (now == clip) return null;
      clip = now;
      if (!Chosen(Owner(Win.GetForegroundWindow()))) return null; // the owner can be a helper program, as with Citrix
      for (int i = 0; i < 5; i++) {
        try {
          IDataObject d = Clipboard.GetDataObject();
          if (d == null || d.GetDataPresent("ExcludeClipboardContentFromMonitorProcessing") || !d.GetDataPresent(DataFormats.UnicodeText)) return null;
          string value = d.GetData(DataFormats.UnicodeText) as string;
          if (now != Win.GetClipboardSequenceNumber()) return null;
          return new Reading { State = "ok", Key = "copy" + now, Text = Unix(value) };
        } catch (ExternalException) { Thread.Sleep(60); }
      }
      return null;
    }
    static Reading Now() {
      if (box.Level == "direct") {
        Follow(Locate());
        if (last != IntPtr.Zero && hook == IntPtr.Zero) return new Reading { State = "blocked" };
        return Read(last);
      }
      // A second matching window can appear while the original element is still readable.
      if (picked == "") {
        List<IntPtr> windows = Windows(); windows.Sort((a, b) => a.ToInt64().CompareTo(b.ToInt64()));
        string handles = string.Join(",", windows);
        if (handles != searchedWindows || (element == null && (DateTime.UtcNow - searched).TotalSeconds > 3)) {
          searchedWindows = handles; searched = DateTime.UtcNow;
          element = Search(windows); version++;
        }
      }
      Reading r = Read(element);
      if (r.State == "missing") {
        if (element != null) version++;
        if (box.Id != "") { element = null; picked = ""; } // look for it again, as for the next exam
      }
      if (r.Key != "") elementKey = r.Key;
      return r;
    }
    static int sentVersion; static bool stalled;
    static string Mark(Reading r) { return r.State + "|" + r.Key + "|" + r.Text; }
    static void Watch() {
      Reading r = box.Level == "clipboard" ? Copied() : Now(); if (r == null) return;
      Application.DoEvents();
      // A program that is only slow keeps its revision.
      bool wait = r.State == "hung", back = stalled && !wait; if (wait && stalled) return;
      stalled = wait;
      if (!wait) {
        string mark = Mark(r); bool same = mark == sent && sentVersion == version; if (same && !back) return;
        if (!same) { sent = mark; sentVersion = Interlocked.Increment(ref version); }
      }
      Map m = new Map(); m["event"] = "text"; m["watch"] = watch; m["version"] = sentVersion;
      m["state"] = r.State; m["key"] = r.Key; m["text"] = r.Text; Send(m);
    }
    static bool Expired(long deadline) {
      return ended || (DateTime.UtcNow.Ticks - 621355968000000000L) / TimeSpan.TicksPerMillisecond >= deadline;
    }
    static bool Matches(Reading r, string key, int revision, string expect, long deadline) {
      return r.State == "ok" && r.Key == key && r.Text == expect && revision == version && !Expired(deadline);
    }
    static string Words(string s) { return Regex.Replace(s, "\\s+", "").ToLowerInvariant(); }
    static void Check(object id, Map request, bool insert) {
      if (mode != "watch" || box == null || box.Level == "clipboard") { Fail(id, "unavailable"); return; }
      string key = Str(request, "key"), expect = Unix(Str(request, "expect")), text = Unix(Str(request, "text"));
      int revision; long deadline = long.MaxValue;
      if (!int.TryParse(Str(request, "version"), out revision) || (insert && !long.TryParse(Str(request, "deadline"), out deadline)) ||
          Expired(deadline) || revision != version || version != sentVersion || expect.Trim() == "") { Fail(id, "changed"); return; }
      int before = lifetime;
      Reading now = Now();
      Application.DoEvents();
      if (!Matches(now, key, revision, expect, deadline) || Mark(now) != sent) {
        if (now.State != "hung" && Mark(now) != sent) version++;
        Fail(id, now.State == "ok" ? "changed" : now.State); return;
      }
      if (!insert) { Send(Reply(id, true)); return; }
      if (text.Length == 0 || text.IndexOf('\0') >= 0) { Fail(id, "characters"); return; }
      Reading after;
      if (box.Level == "direct") {
        IntPtr h = last, got; long limit;
        bool unicode = Win.IsWindowUnicode(h);
        text = Fit(text, unicode); if (String.IsNullOrEmpty(text)) { Fail(id, "characters"); return; }
        string lines = text.Replace("\n", "\r\n");
        if (!Ask(h, 0xD5, 0, 0, out limit)) { Fail(id, "hung"); return; }
        limit &= 0xFFFFFFFFL;
        if (limit > 0 && (unicode ? lines.Length : Encoding.Default.GetByteCount(lines)) > limit) { Fail(id, "toolong"); return; }
        Application.DoEvents();
        if (revision != version || Expired(deadline) || Locate() != h) { Fail(id, "changed"); return; }
        if (!Ask(h, 0xB1, 0, -1, out limit)) { Fail(id, "hung"); return; }
        // Selecting can run application code. Check both the contents and the selection afterwards.
        now = Now();
        int first, end;
        bool selected = Win.Selection(h, 0xB0, out first, out end, HUNG, 2000, out got) != IntPtr.Zero &&
                        first == 0 && end == expect.Replace("\n", "\r\n").Length;
        Application.DoEvents();
        if (!selected || !Matches(now, key, revision, expect, deadline)) {
          if (selected && now.Key == key && now.Text == expect) Ask(h, 0xB1, -1, -1, out limit);
          sent = ""; version++; Fail(id, now.State == "ok" ? "changed" : now.State); return;
        }
        // Replace as if typed, with native Undo and change notification.
        bool delivered = Win.SendText(h, 0xC2, (IntPtr)1, lines, HUNG, 5000, out got) != IntPtr.Zero;
        // What a program does in answer to the change belongs to this write.
        if (delivered) for (int i = 0; i < 5; i++) { Thread.Sleep(20); Application.DoEvents(); }
        after = delivered ? Now() : new Reading { State = "hung" };
      } else {
        AutomationElement e = element; Box b = box; string owner = process;
        string result = Within(delegate {
          ValuePattern v; Reading current = Accessible(e, b, owner, out v);
          if (!Matches(current, key, revision, expect, deadline)) return "changed";
          v.SetValue(text); return "set";
        }, "unsure");
        if (result == "changed") { sent = ""; version++; Fail(id, "changed"); return; }
        // The provider can raise its value notification after SetValue has returned.
        if (result == "set") Thread.Sleep(100);
        after = Read(e);
        for (int i = 0; result == "set" && i < 10 && after.State == "ok" && after.Text == expect; i++) { Thread.Sleep(100); after = Read(e); }
      }
      Application.DoEvents();
      // A lock or window change during the write makes even an exact readback unsafe for Undo.
      int observed = Interlocked.Increment(ref version);
      bool held = after.State == "ok" && after.Key == key && before == lifetime, exact = held && after.Text == text;
      Map m = Reply(id, exact);
      // The program can change the look of the report. Anything else may be a new dictation, never the target of Undo.
      if (exact || (held && after.Text != expect && Words(after.Text) == Words(text))) {
        sent = Mark(after); sentVersion = observed; m["version"] = sentVersion; m["after"] = after.Text;
      } else { sent = ""; version++; }
      if (!exact) {
        m["reason"] = after.State == "ok" && after.Text != expect ? "mismatch" : "unsure"; m["text"] = text;
      }
      Send(m);
    }

    [DllImport("user32.dll")] static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);
    [DllImport("user32.dll")] static extern IntPtr GetKeyboardLayout(uint thread);
    [DllImport("user32.dll")] static extern int GetKeyboardLayoutList(int n, [Out] IntPtr[] list);
    static string Language(IntPtr keyboard) { try { return System.Globalization.CultureInfo.GetCultureInfo((int)(keyboard.ToInt64() & 0xFFFF)).TwoLetterISOLanguageName; } catch { return ""; } }
    /* The answer names the language Windows will listen in, that of the keyboard, and the others that are installed. */
    static void Voice(object id) {
      IntPtr front = Win.GetForegroundWindow(); uint pid;
      if (process != "" && Chosen(Owner(front))) { Fail(id, "elsewhere"); return; } // never into the dictation program
      keybd_event(0x5B, 0, 0, UIntPtr.Zero); keybd_event(0x48, 0, 0, UIntPtr.Zero); keybd_event(0x48, 0, 2, UIntPtr.Zero); keybd_event(0x5B, 0, 2, UIntPtr.Zero);
      IntPtr[] all = new IntPtr[GetKeyboardLayoutList(0, null)]; GetKeyboardLayoutList(all.Length, all);
      Map m = Reply(id, true); m["language"] = Language(GetKeyboardLayout(Win.GetWindowThreadProcessId(front, out pid)));
      m["languages"] = Array.ConvertAll(all, delegate (IntPtr k) { return Language(k); }); Send(m);
    }

    static bool firstLine = true;
    static void Handle(string line) {
      // The first line can start with a byte order mark, depending on the computer's settings.
      int start = firstLine ? line.IndexOf('{') : 0; firstLine = false; if (start < 0) return;
      Map m; try { m = Json.Deserialize<Map>(line.Substring(start)); } catch { return; }
      if (m == null) return;
      object id; m.TryGetValue("id", out id); string cmd = Str(m, "cmd");
      try {
        if (cmd == "apps") Apps(id);
        else if (cmd == "check" || cmd == "insert") Check(id, m, cmd == "insert");
        else if (cmd == "voice") Voice(id);
        else if (cmd == "stop" || cmd == "pick" || cmd == "watch") {
          string name = Str(m, "process"), confirm = Str(m, "pickKey");
          bool keep = mode == "pick" && confirm != "" && picked == confirm && process == name;
          mode = ""; box = null; sent = ""; stalled = false; Follow(IntPtr.Zero); version++; watch = id;
          if (listening != null) Within(delegate { Listen(null); return true; }, false);
          if (!keep) { picked = ""; element = null; elementKey = ""; pinned = IntPtr.Zero; }
          process = name;
          if (cmd == "stop") { Send(Reply(id, true)); return; }
          if (cmd == "pick") { mode = "pick"; silent = 0; Send(Reply(id, process != "")); return; }
          if (!keep && confirm != "") { Fail(id, "pick"); return; }
          object given; Map b = m.TryGetValue("box", out given) ? given as Map : null;
          Box next = b == null ? Known(process) : new Box { Level = Str(b, "level"), Window = Stable(Str(b, "window")), Class = Str(b, "class"), Id = Str(b, "id") };
          int index; if (b != null && int.TryParse(Str(b, "index"), out index)) next.Index = Math.Max(0, index);
          if (b != null && int.TryParse(Str(b, "count"), out index)) next.Count = index;
          if (process == "" || next == null || !Regex.IsMatch(next.Level, "^(direct|accessible|clipboard)$")) { mode = ""; Fail(id, "pick"); return; }
          remembered = Str(m, "remembered") == "True";
          box = next; mode = "watch"; searched = DateTime.MinValue;
          if (next.Level == "clipboard") clip = Win.GetClipboardSequenceNumber();
          Map r = Reply(id, true); r["level"] = next.Level; Send(r);
        } else Fail(id, "unknown");
      } catch (Exception e) { Fail(id, "error " + e.GetType().Name); }
    }

    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr c);
    public static void Run(uint onlyThread) {
      Win.OnlyThread = onlyThread;
      try { SetProcessDpiAwarenessContext((IntPtr)(-4)); } catch { } // real pixels, so that the frame fits the box
      Thread t = new Thread(delegate () {
        try { string line; while ((line = Console.In.ReadLine()) != null) lock (Lines) Lines.Enqueue(line); } catch { }
        ended = true;
      });
      t.IsBackground = true; t.Start();
      Map hello = new Map(); hello["event"] = "ready"; Send(hello);
      DateTime next = DateTime.MinValue;
      while (true) {
        if (ended) return;
        if (hook != IntPtr.Zero) Application.DoEvents();
        string line = null; lock (Lines) if (Lines.Count > 0) line = Lines.Dequeue();
        if (line != null) { Handle(line); continue; }
        if (ended) return;
        if (mode != "" && DateTime.UtcNow >= next) {
          try { if (mode == "watch") Watch(); else Pick(); } catch { }
          next = DateTime.UtcNow.AddMilliseconds(400);
        }
        Thread.Sleep(40);
      }
    }
  }
}
'@
[RRW.Helper]::Run($OnlyThread)
