# Tests helper.ps1 against the stand-in windows in test/fake-apps.ps1. Never touches a real program.
# The tests that need the keyboard run with -Focus, or on a build server. Without it the windows stay off the screen.
param([switch]$Focus)
$ErrorActionPreference = 'Stop'
if ($env:CI) { $Focus = $true }
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$script:total = 0; $script:fails = @(); $script:id = 0; $script:events = New-Object Collections.Queue
function Test-That($name, $ok, $detail) { $script:total++; if (-not $ok) { $script:fails += "$name$(if ($detail) { ": $detail" })" } }
function Start-Script($file, $more) {
  $i = New-Object Diagnostics.ProcessStartInfo "$env:WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe", "-NoProfile -NonInteractive -STA -ExecutionPolicy Bypass -File `"$file`" $more"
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
  $script:helper.StandardInput.WriteLine((ConvertTo-Ascii ($o | ConvertTo-Json -Compress -Depth 5)))
  $end = [DateTime]::UtcNow.AddMilliseconds($ms)
  while ([DateTime]::UtcNow -lt $end) {
    $line = Read-Line $script:helper 500; if (-not $line) { continue }
    Test-That 'answers stay plain ASCII' ($line -notmatch '[^\x20-\x7e]')
    $m = $line | ConvertFrom-Json
    if ($m.event) { $script:events.Enqueue($m) } elseif ($m.id -eq $script:id) { return $m }
  }
  throw "No answer to $($o.cmd)"
}
# Waits for an event that fits. Earlier ones are dropped.
function Wait-Event([scriptblock]$test, $ms = 9000) {
  $end = [DateTime]::UtcNow.AddMilliseconds($ms)
  while ([DateTime]::UtcNow -lt $end) {
    if ($script:events.Count) { $_ = $script:events.Dequeue() } else { $line = Read-Line $script:helper 300; if (-not $line) { continue }; $_ = $line | ConvertFrom-Json }
    $m = $_; if ($m.event -and (& $test $m)) { return $m }
  }
}
$script:fake = Start-Script "$root\test\fake-apps.ps1" $(if ($Focus) { '' } else { '-Hidden' })
$script:helper = Start-Script "$root\helper.ps1"
try {
  $line = Read-Line $script:fake 60000; if ($line -ne 'ready') { throw "The stand-in windows did not start. $line" }
  $line = Read-Line $script:helper 60000; if ($line -notmatch '"ready"') { throw "The helper did not start. $line" }
  $e = [string][char]0xE9; $ge = [string][char]0x2265; $nb = [string][char]0x202F; $dash = [string][char]0x2013
  $memo = @{ level = 'direct'; window = 'TFormTexteRadiologiste'; class = 'TMemo'; id = ''; index = 0 }

  $script:helper.StandardInput.Write([string][char]0xFEFF + '??') # what some computers put before the first line
  $r = Invoke-Helper @{ cmd = 'apps' }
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
  [void](Send-Fake 'limit memo 50')
  $r = Invoke-Helper @{ cmd = 'insert'; key = $key; expect = $said; text = ('x' * 200) }
  Test-That 'does not cut a report to the size of the box' ($r.reason -eq 'toolong')

  [void](Send-Fake 'enable memo 0')
  Test-That 'a locked box is reported without its text' ((Wait-Event { param($m) $m.state -eq 'disabled' }).text -eq '')
  $r = Invoke-Helper @{ cmd = 'insert'; key = $key; expect = $said; text = 'REPORT' }; Test-That 'does not write into a locked box' ($r.reason -eq 'disabled')
  [void](Send-Fake 'enable memo 1'); [void](Wait-Event { param($m) $m.state -eq 'ok' })
  [void](Send-Fake 'hang 4500')
  $watch = [Diagnostics.Stopwatch]::StartNew()
  $r = Invoke-Helper @{ cmd = 'insert'; key = $key; expect = $said; text = 'REPORT' }
  Test-That 'gives up on a program that hangs' ($r.reason -eq 'hung' -and $watch.Elapsed.TotalSeconds -lt 6) "$($r.reason) $($watch.Elapsed.TotalSeconds)"
  Start-Sleep -Milliseconds 2800
  $script:events.Clear(); [void](Send-Fake 'type memo  More.'); $m = Wait-Event { param($m) $m.text -and $m.text.EndsWith('More.') }
  Test-That 'recovers afterwards, with nothing written late' ($m.text -ceq "$said More.") $m.text
  [void](Send-Fake 'show memo 0'); Test-That 'reports a closed window' ([bool](Wait-Event { param($m) $m.state -eq 'missing' })); [void](Send-Fake 'show memo 1')

  $second = @{ level = 'direct'; window = 'FakeTwoBoxes'; class = 'Edit'; id = ''; index = 1 }
  [void](Send-Fake 'type first Left alone.'); [void](Send-Fake 'type second Dictated here.')
  [void](Invoke-Helper @{ cmd = 'watch'; process = 'powershell'; box = $second })
  $m = Wait-Event { param($m) $m.state -eq 'ok' }; Test-That 'reads the second of two boxes' ($m.text -eq 'Dictated here.') $m.text
  foreach ($case in @(@(2, 'secret'), @(3, 'readonly'))) {
    $second.index = $case[0]; $script:events.Clear(); [void](Invoke-Helper @{ cmd = 'watch'; process = 'powershell'; box = $second })
    $m = Wait-Event { param($m) $m.event -eq 'text' }; Test-That "refuses a $($case[1]) box" ($m.state -eq $case[1] -and $m.text -eq '') $m.state
  }

  # WPF has no ordinary Windows text box, so this goes through accessibility.
  $wpf = @{ level = 'accessible'; window = ''; class = 'TextBox'; id = 'report'; index = 0 }
  [void](Send-Fake "type wpf Scan du thorax ${ge} 6 mm."); $script:events.Clear()
  [void](Invoke-Helper @{ cmd = 'watch'; process = 'powershell'; box = $wpf })
  $m = Wait-Event { param($m) $m.state -eq 'ok' }; Test-That 'reads through accessibility' ($m.text -ceq "Scan du thorax ${ge} 6 mm.") $m.text
  $r = Invoke-Helper @{ cmd = 'insert'; key = $m.key; expect = 'Else'; text = 'REPORT' }; Test-That 'same check through accessibility' ($r.reason -eq 'changed')
  $r = Invoke-Helper @{ cmd = 'insert'; key = $m.key; expect = $m.text; text = $report }
  Test-That 'writes through accessibility' ($r.ok -and $r.after -ceq $report) ($r | ConvertTo-Json -Compress)

  if ($Focus) {
    [void](Invoke-Helper @{ cmd = 'pick'; process = 'powershell' }); $script:events.Clear()
    [void](Send-Fake 'focus memo'); $m = Wait-Event { param($m) $m.event -eq 'candidate' }
    Test-That 'finds the box that was clicked' ($m.box.level -eq 'direct' -and $m.box.class -eq 'TMemo' -and $m.box.window -eq 'TFormTexteRadiologiste') ($m | ConvertTo-Json -Compress)
    [void](Send-Fake 'focus second'); $m = Wait-Event { param($m) $m.event -eq 'candidate' }; Test-That 'tells two boxes apart' ($m.box.index -eq 1) ($m | ConvertTo-Json -Compress)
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
