# Tests helper.ps1 against the stand-in windows in test/fake-apps.ps1. Never touches a real program.
# The tests that need the keyboard run with -Focus, or on a build server. Without it the windows stay off the screen.
param([switch]$Focus)
$ErrorActionPreference = 'Stop'
if ($env:CI) { $Focus = $true }
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$script:total = 0; $script:fails = @(); $script:id = 0; $script:events = New-Object Collections.Queue
function Test-That($name, $ok, $detail) { $script:total++; if (-not $ok) { $script:fails += "$name$(if ($detail) { ": $detail" })" } }
function Start-Script($file, $more, $x86 = $false) {
  $i = New-Object Diagnostics.ProcessStartInfo "$env:WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe", "-NoProfile -NonInteractive -STA -ExecutionPolicy Bypass -File `"$file`" $more"
  if ($x86 -and [Environment]::Is64BitOperatingSystem) { $i.FileName = "$env:WINDIR\SysWOW64\WindowsPowerShell\v1.0\powershell.exe" }
  $i.UseShellExecute = $false; $i.CreateNoWindow = $true; $i.RedirectStandardInput = $true; $i.RedirectStandardOutput = $true
  $p = [Diagnostics.Process]::Start($i)
  $p | Add-Member -NotePropertyName Next -NotePropertyValue $null; $p
}
function Read-Line($p, $ms) {
  if (-not $p.Next) { $p.Next = $p.StandardOutput.ReadLineAsync() }
  if (-not $p.Next.Wait($ms)) { return $null }
  $line = $p.Next.Result; $p.Next = $null; $line
}
function Send-Fake($line, $ms = 5000) { $script:fake.StandardInput.WriteLine((ConvertTo-Ascii $line)); Read-Line $script:fake $ms }
function ConvertTo-Ascii($s) { -join ($s.ToCharArray() | ForEach-Object { if ([int]$_ -gt 126) { '\u{0:x4}' -f [int]$_ } else { $_ } }) }
function Invoke-Helper($o, $ms = 15000) {
  $script:id++; $o.id = $script:id
  if ($o.cmd -eq 'insert') {
    if (!$o.ContainsKey('version')) { $o.version = $script:version }
    if (!$o.ContainsKey('deadline')) { $o.deadline = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() + 12000 }
  }
  $script:helper.StandardInput.WriteLine((ConvertTo-Ascii ($o | ConvertTo-Json -Compress -Depth 5)))
  $end = [DateTime]::UtcNow.AddMilliseconds($ms)
  while ([DateTime]::UtcNow -lt $end) {
    $line = Read-Line $script:helper 500; if (-not $line) { continue }
    Test-That 'answers stay plain ASCII' ($line -notmatch '[^\x20-\x7e]')
    $m = $line | ConvertFrom-Json
    if ($m.event) { $script:events.Enqueue($m) } elseif ($m.id -eq $script:id) {
      if ($m.version) { $script:version = $m.version }
      return $m
    }
  }
  throw "No answer to $($o.cmd)"
}
# Waits for an event that fits. Earlier ones are dropped.
function Wait-Event([scriptblock]$test, $ms = 9000) {
  $end = [DateTime]::UtcNow.AddMilliseconds($ms)
  while ([DateTime]::UtcNow -lt $end) {
    if ($script:events.Count) { $_ = $script:events.Dequeue() } else { $line = Read-Line $script:helper 300; if (-not $line) { continue }; $_ = $line | ConvertFrom-Json }
    $m = $_; if ($m.event -and (& $test $m)) {
      if ($m.event -eq 'text') { $script:version = $m.version }
      return $m
    }
  }
}
$script:fake = Start-Script "$root\test\fake-apps.ps1" $(if ($Focus) { '' } else { '-Hidden' }) $true
try {
  $line = Read-Line $script:fake 60000; if ($line -ne 'ready') { throw "The stand-in windows did not start. $line" }
  # Only enumerate windows belonging to the stand-in, even when other programs are open.
  $thread = [uint32](Send-Fake 'thread x')
  if (!$thread) { throw 'No stand-in thread' }
  $script:helper = Start-Script "$root\helper.ps1" "-OnlyThread $thread"
  $line = Read-Line $script:helper 60000; if ($line -notmatch '"ready"') { throw "The helper did not start. $line" }
  $e = [string][char]0xE9; $ge = [string][char]0x2265; $nb = [string][char]0x202F; $dash = [string][char]0x2013
  $memo = @{ level = 'direct'; window = 'TFormTexteRadiologiste'; class = 'TMemo'; id = ''; index = 0 }
  $source = Get-Content -LiteralPath "$root\helper.ps1" -Raw
  $pick = [regex]::Match($source, '(?s)static void Pick\(\).*?/\* ---------- watching').Value
  Test-That 'picking never reads an unconfirmed value' ($pick -and $pick -notmatch 'Read\(f\)|Current\.Value')
  Test-That 'the outline releases its timer' ($source -match 't\.Dispose\(\)')

  $script:helper.StandardInput.Write([string][char]0xFEFF + '??') # what some computers put before the first line
  $r = Invoke-Helper @{ cmd = 'apps' }
  Test-That 'only lists the stand-in' ($r.apps.Count -eq 1 -and $r.apps[0].process -eq 'powershell')
  Test-That 'lists programs without window titles' ($r.ok -and -not ($r | ConvertTo-Json -Depth 5).Contains('Texte radiologiste'))
  $r = Invoke-Helper @{ cmd = 'insert'; key = 'w1'; expect = ''; text = 'x' }
  Test-That 'refuses to insert before a box is chosen' ($r.reason -eq 'unavailable')
  $r = Invoke-Helper @{ cmd = 'watch'; process = 'powershell' }
  Test-That 'asks for the box of an unknown program' ($r.reason -eq 'pick')
  $r = Invoke-Helper @{ cmd = 'watch'; process = 'MediFilm-not-open'; box = $memo }
  Test-That 'reports a program that is not open' ((Wait-Event { param($m) $m.event -eq 'text' }).state -eq 'missing')

  $r = Invoke-Helper @{ cmd = 'watch'; process = 'powershell'; box = $memo }; Test-That 'watches the chosen box' $r.ok
  $m = Wait-Event { param($m) $m.event -eq 'text' -and $m.state -eq 'ok' }; Test-That 'starts with an empty box' ($m -and $m.text -eq '')
  [void](Send-Fake "type memo IRM du genou gauche. ")
  $m = Wait-Event { param($m) $m.text -eq 'IRM du genou gauche. ' }; Test-That 'sees dictated words' ([bool]$m)
  [void](Send-Fake "type memo D${e}chirure.\nFin."); $said = "IRM du genou gauche. D${e}chirure.`nFin."
  $m = Wait-Event { param($m) $m.text -ceq $said }; Test-That 'keeps accents and line breaks' ([bool]$m); $key = $m.key
  Test-That 'ties each reading to its watch and revision' ($m.watch -eq $script:id -and $m.version)
  $script:helper.StandardInput.WriteLine('bad frame {"cmd":"stop"}')
  $r = Invoke-Helper @{ cmd = 'check'; key = $key; version = $m.version; expect = $said }
  Test-That 'rechecks the chosen text and ignores a malformed frame' $r.ok
  if (!$r.ok) {
    [void](Invoke-Helper @{ cmd = 'watch'; process = 'powershell'; box = $memo })
    [void](Wait-Event { param($m) $m.state -eq 'ok' })
  }

  $r = Invoke-Helper @{ cmd = 'insert'; key = $key; expect = 'Another patient.'; text = 'REPORT' }
  Test-That 'does not write over different text' ($r.reason -eq 'changed')
  $r = Invoke-Helper @{ cmd = 'insert'; key = 'w1'; expect = $said; text = 'REPORT' }
  Test-That 'does not write into another window' ($r.reason -eq 'changed')
  $before = [int]((Send-Fake 'changes x') -replace '\D')
  $report = "MRI`n`nFINDINGS:`n`nL${e}sion ${ge} 6${nb}mm, L4${dash}L5."
  $r = Invoke-Helper @{ cmd = 'insert'; key = $key; expect = $said; text = $report }
  $fitted = "MRI`n`nFINDINGS:`n`nL${e}sion >= 6 mm, L4${dash}L5."
  Test-That 'replaces the text and fits old character sets' ($r.ok -and $r.after -ceq $fitted) ($r | ConvertTo-Json -Compress)
  Test-That 'the program is told that its text changed' ([int]((Send-Fake 'changes x') -replace '\D') -gt $before)
  $m = Wait-Event { param($m) $m.event -eq 'text' } 1500; Test-That 'does not report its own insertion as dictation' (-not $m)
  $r = Invoke-Helper @{ cmd = 'insert'; key = $key; expect = $r.after; text = $said }
  Test-That 'undo puts the dictation back' ($r.ok -and $r.after -ceq $said)
  $r = Invoke-Helper @{ cmd = 'insert'; key = $key; expect = $said; text = "`n$said`n`n" }
  Test-That 'keeps blank lines at the ends' ($r.ok -and $r.after -ceq "`n$said`n`n")
  $r = Invoke-Helper @{ cmd = 'insert'; key = $key; expect = $r.after; text = $said }
  $r = Invoke-Helper @{ cmd = 'insert'; key = $key; expect = $said; text = "Kanji $([char]0x6F22)" }
  Test-That 'refuses characters the program cannot hold' ($r.reason -eq 'characters')
  $long = ("Finding number $e. " * 1200).Trim()
  $r = Invoke-Helper @{ cmd = 'insert'; key = $key; expect = $said; text = $long }
  Test-That 'handles a very long report' ($r.ok -and $r.after.Length -eq $long.Length) "$($r.reason) $($r.after.Length)"
  $r = Invoke-Helper @{ cmd = 'insert'; key = $key; expect = $long; text = $said }; Test-That 'and back' $r.ok
  $r = Invoke-Helper @{ cmd = 'insert'; key = $key; expect = $said; text = "Test $([char]0xD83D)$([char]0xDE00)" }
  Test-That 'surrogate pairs are reported as unsupported on ANSI' ($r.reason -eq 'characters') $r.reason
  foreach ($case in @(@('an expired request', @{ deadline = 1; text = 'Too late' }), @('an embedded zero', @{ text = "Cut$([char]0)off" }))) {
    $r = Invoke-Helper (@{ cmd = 'insert'; key = $key; expect = $said } + $case[1])
    Test-That "refuses $($case[0]) before changing text" (!$r.ok -and !$r.after)
    if ($r.after) { [void](Invoke-Helper @{ cmd = 'insert'; key = $key; expect = $r.after; text = $said }) }
  }
  [void](Send-Fake 'retitle x 1')
  $r = Invoke-Helper @{ cmd = 'insert'; key = $key; expect = $said; text = $report }
  Test-That 'a title that changes with the text is no failure' ($r.ok -and $r.after -ceq $fitted) ($r | ConvertTo-Json -Compress)
  $m = Wait-Event { param($m) $m.event -eq 'text' } 1500; Test-That 'and does not look like a new exam' (-not $m)
  $r = Invoke-Helper @{ cmd = 'insert'; key = $key; expect = $fitted; text = $said }; Test-That 'so Undo still works' ($r.ok -and $r.after -ceq $said) $r.reason
  [void](Send-Fake 'retitle x 0'); [void](Send-Fake 'upper x')
  $r = Invoke-Helper @{ cmd = 'insert'; key = $key; expect = $said; text = 'Normal knee.' }
  Test-That 'says what a program made of the report' ($r.reason -eq 'mismatch' -and $r.after -ceq 'NORMAL KNEE.') ($r | ConvertTo-Json -Compress)
  $r = Invoke-Helper @{ cmd = 'insert'; key = $key; expect = 'NORMAL KNEE.'; text = $said }; Test-That 'and can give the dictation back' $r.ok $r.reason
  [void](Send-Fake 'parent memo 0')
  $m = Wait-Event { param($m) $m.state -eq 'disabled' } 1500
  Test-That 'does not read a disabled report window' ($m -and !$m.text)
  [void](Send-Fake 'parent memo 1'); [void](Wait-Event { param($m) $m.state -eq 'ok' } 1500)
  $old = $script:version
  [void](Send-Fake ("replace memo " + $said.Replace("`n", '\n')))
  $m = Wait-Event { param($m) $m.state -eq 'ok' -and $m.version -ne $old } 2000
  Test-That 'sees a clear and refill between polls' ($m -and $m.text -ceq $said)
  $r = Invoke-Helper @{ cmd = 'insert'; key = $key; expect = $said; version = $old; text = 'Stale' }
  Test-That 'rejects a previous exam with identical text' ($r.reason -eq 'changed')
  if ($r.after) { [void](Invoke-Helper @{ cmd = 'insert'; key = $key; expect = $r.after; text = $said }) }
  [void](Send-Fake 'limit memo 50')
  $r = Invoke-Helper @{ cmd = 'insert'; key = $key; expect = $said; text = ('x' * 200) }
  Test-That 'does not cut a report to the size of the box' ($r.reason -eq 'toolong')

  [void](Send-Fake 'enable memo 0')
  Test-That 'a locked box is reported without its text' ((Wait-Event { param($m) $m.state -eq 'disabled' }).text -eq '')
  $r = Invoke-Helper @{ cmd = 'insert'; key = $key; expect = $said; text = 'REPORT' }; Test-That 'does not write into a locked box' ($r.reason -eq 'disabled')
  [void](Send-Fake 'enable memo 1'); [void](Wait-Event { param($m) $m.state -eq 'ok' })
  $calm = $script:version; [void](Send-Fake 'hang 4500')
  $watch = [Diagnostics.Stopwatch]::StartNew()
  $r = Invoke-Helper @{ cmd = 'insert'; key = $key; expect = $said; text = 'REPORT' }
  Test-That 'gives up on a program that hangs' ($r.reason -eq 'hung' -and $watch.Elapsed.TotalSeconds -lt 6) "$($r.reason) $($watch.Elapsed.TotalSeconds)"
  Start-Sleep -Milliseconds 2800
  $r = Invoke-Helper @{ cmd = 'insert'; key = $key; expect = $said; version = $calm; text = $said }
  Test-That 'a program that was only slow keeps the approval' $r.ok $r.reason
  $script:events.Clear(); [void](Send-Fake 'type memo  More.'); $m = Wait-Event { param($m) $m.text -and $m.text.EndsWith('More.') }
  Test-That 'recovers afterwards, with nothing written late' ($m.text -ceq "$said More.") $m.text
  [void](Send-Fake 'lockagain memo')
  $r = Invoke-Helper @{ cmd = 'insert'; key = $m.key; expect = $m.text; text = 'Identical text in a new exam.' }
  Test-That 'a lock and unlock during insertion cannot authorise Undo' (!$r.ok -and !$r.after -and $r.reason -eq 'mismatch')
  $m = Wait-Event { param($m) $m.state -eq 'ok' } 1800
  Test-That 'the new exam really holds the same text' ($m.text -eq 'Identical text in a new exam.') $m.text
  [void](Send-Fake 'delay memo')
  $r = Invoke-Helper @{ cmd = 'insert'; key = $m.key; expect = $m.text; text = 'Slow report.' }
  Test-That 'a timed out change is uncertain' ($r.reason -eq 'unsure' -and !$r.after) $r.reason
  Test-That 'and is seen when it arrives' ([bool](Wait-Event { param($m) $m.text -eq 'Slow report.' }))
  [void](Send-Fake 'show memo 0'); Test-That 'reports a closed window' ([bool](Wait-Event { param($m) $m.state -eq 'missing' })); [void](Send-Fake 'show memo 1')

  $second = @{ level = 'direct'; window = 'FakeTwoBoxes'; class = 'Edit'; id = ''; index = 1 }
  [void](Send-Fake 'type first Left alone.'); [void](Send-Fake 'type second Dictated here.')
  [void](Invoke-Helper @{ cmd = 'watch'; process = 'powershell'; box = $second })
  $m = Wait-Event { param($m) $m.state -eq 'ok' }; Test-That 'reads the second of two boxes' ($m.text -eq 'Dictated here.') $m.text
  $script:events.Clear()
  [void](Invoke-Helper @{ cmd = 'watch'; process = 'powershell'; box = $second; remembered = $true })
  $m = Wait-Event { param($m) $m.event -eq 'text' }
  Test-That 'a saved index alone cannot identify one of several fields' ($m.state -eq 'ambiguous' -and !$m.text)
  $script:events.Clear(); $second.count = 4 # with the password and the locked box
  [void](Invoke-Helper @{ cmd = 'watch'; process = 'powershell'; box = $second; remembered = $true })
  $m = Wait-Event { param($m) $m.event -eq 'text' }; Test-That 'the same layout can' ($m.text -eq 'Dictated here.') $m.state
  foreach ($case in @(@(2, 'secret'), @(3, 'readonly'))) {
    $second.index = $case[0]; $script:events.Clear(); [void](Invoke-Helper @{ cmd = 'watch'; process = 'powershell'; box = $second })
    $m = Wait-Event { param($m) $m.event -eq 'text' }; Test-That "refuses a $($case[1]) box" ($m.state -eq $case[1] -and $m.text -eq '') $m.state
  }

  # WPF has no ordinary Windows text box, so this goes through accessibility.
  $wpf = @{ level = 'accessible'; window = ''; class = 'TextBox'; id = 'report'; index = 0 }
  [void](Send-Fake "type wpf Scan du thorax ${ge} 6 mm."); $script:events.Clear()
  [void](Invoke-Helper @{ cmd = 'watch'; process = 'powershell'; box = $wpf })
  $m = Wait-Event { param($m) $m.state -eq 'ok' }; Test-That 'reads through accessibility' ($m.text -ceq "Scan du thorax ${ge} 6 mm.") $m.text
  $wpf.window = 'HwndWrapper[old]'
  [void](Invoke-Helper @{ cmd = 'watch'; process = 'powershell'; box = $wpf; remembered = $true })
  $m = Wait-Event { param($m) $m.event -eq 'text' }
  Test-That 'a saved WPF box does not depend on the old window GUID' ($m.state -eq 'ok')
  $r = Invoke-Helper @{ cmd = 'insert'; key = $m.key; expect = 'Else'; text = 'REPORT' }; Test-That 'same check through accessibility' ($r.reason -eq 'changed')
  $r = Invoke-Helper @{ cmd = 'insert'; key = $m.key; expect = $m.text; text = $report }
  Test-That 'writes through accessibility' ($r.ok -and $r.after -ceq $report) ($r | ConvertTo-Json -Compress)
  $echo = Wait-Event { param($m) $m.event -eq 'text' } 900
  Test-That 'does not mistake its own accessible write for a new exam' (!$echo)
  $old = $script:version
  [void](Send-Fake ("replace wpf " + $report.Replace("`n", '\n')))
  $m = Wait-Event { param($m) $m.state -eq 'ok' -and $m.version -ne $old } 2000
  Test-That 'notices an identical new exam through accessibility' ($m -and $m.text -ceq $report) ($m | ConvertTo-Json -Compress)
  [void](Send-Fake 'duplicate wpf')
  $r = Invoke-Helper @{ cmd = 'check'; key = $m.key; version = $m.version; expect = $report }
  Test-That 'a second matching window invalidates an automatic accessibility choice' (!$r.ok)
  [void](Invoke-Helper @{ cmd = 'stop' }); $script:events.Clear()
  [void](Invoke-Helper @{ cmd = 'watch'; process = 'Missing-stand-in'; box = $wpf })
  $m = Wait-Event { param($m) $m.event -eq 'text' }
  Test-That 'cannot reuse an accessibility box from another program' ($m.state -eq 'missing' -and !$m.text)
  [void](Send-Fake 'another x'); $script:events.Clear()
  [void](Invoke-Helper @{ cmd = 'watch'; process = 'powershell'; box = $memo })
  $m = Wait-Event { param($m) $m.event -eq 'text' }
  Test-That 'does not guess between two report windows' ($m.state -eq 'ambiguous' -and !$m.text)
  [void](Send-Fake 'show other 0')

  if ($Focus) {
    [void](Send-Fake 'handleid memo'); [void](Send-Fake 'show memo 1')
    [void](Invoke-Helper @{ cmd = 'pick'; process = 'powershell' }); $script:events.Clear()
    [void](Send-Fake 'focus memo'); $m = Wait-Event { param($m) $m.event -eq 'candidate' }
    Test-That 'finds the box that was clicked' ($m.box.level -eq 'direct' -and $m.box.class -eq 'TMemo' -and $m.box.window -eq 'TFormTexteRadiologiste') ($m | ConvertTo-Json -Compress)
    Test-That 'does not remember an id that changes with every window' ($m.box.id -eq '') $m.box.id
    [void](Invoke-Helper @{ cmd = 'watch'; process = 'powershell'; pickKey = $m.key; box = $m.box }); $first = Wait-Event { param($m) $m.state -eq 'ok' }
    Test-That 'follows the box that was clicked' ($first.key -eq $m.key) $first.key
    [void](Send-Fake 'replace other Next exam.'); [void](Send-Fake 'show memo 0'); [void](Send-Fake 'show other 1')
    $next = Wait-Event { param($m) $m.state -eq 'ok' -and $m.text -eq 'Next exam.' }
    Test-That 'finds the box of the next exam without being shown again' ($next -and $next.key -ne $first.key) ($next | ConvertTo-Json -Compress)
    [void](Send-Fake 'show other 0'); [void](Send-Fake 'show memo 1')
    [void](Invoke-Helper @{ cmd = 'pick'; process = 'powershell' }); $script:events.Clear()
    [void](Send-Fake 'focus second'); $m = Wait-Event { param($m) $m.event -eq 'candidate' }; Test-That 'tells two boxes apart' ($m.box.index -eq 1 -and $m.box.count -ge 2) ($m | ConvertTo-Json -Compress)
    [void](Send-Fake 'focus password'); Test-That 'never offers a password box' (-not (Wait-Event { param($m) $m.event -eq 'candidate' } 2500))
    [void](Send-Fake 'focus wpf'); $m = Wait-Event { param($m) $m.event -eq 'candidate' }; Test-That 'finds a box through accessibility' ($m.box.level -eq 'accessible' -and $m.box.id -eq 'report') ($m | ConvertTo-Json -Compress)
    [void](Send-Fake 'focus wpfsecret'); Test-That 'never offers a WPF password box' (-not (Wait-Event { param($m) $m.event -eq 'candidate' } 2500))
    [void](Send-Fake 'focus memo'); Test-That 'never opens voice typing in the dictation program' ((Invoke-Helper @{ cmd = 'voice' }).reason -eq 'elsewhere')
    [void](Invoke-Helper @{ cmd = 'watch'; process = 'powershell'; box = @{ level = 'clipboard' } }); $script:events.Clear()
    [void](Send-Fake 'copy Copied dictation.'); $m = Wait-Event { param($m) $m.event -eq 'text' }; Test-That 'sees text copied in the chosen program' ($m.text -eq 'Copied dictation.') $m.text
    [void](Invoke-Helper @{ cmd = 'watch'; process = 'someone-else'; box = @{ level = 'clipboard' } }); $script:events.Clear()
    [void](Send-Fake 'copy Private.'); Test-That 'ignores text copied anywhere else' (-not (Wait-Event { param($m) $m.event -eq 'text' } 1500))
  }
  $script:helper.StandardInput.Close(); Test-That 'ends with the side window' ($script:helper.WaitForExit(5000))
} finally {
  foreach ($p in $script:fake, $script:helper) { if ($p -and -not $p.HasExited) { $p.Kill() } }
}
$script:fails | ForEach-Object { "FAIL $_" }
"$($script:total - $script:fails.Count) of $script:total helper checks passed$(if (-not $Focus) { ' (keyboard checks skipped, use -Focus)' })"
if ($script:fails.Count) { exit 1 }
