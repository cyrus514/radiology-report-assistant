# Turns the text files in library\ into the JSON files the page loads.
#   .\build.ps1               validate the library and rebuild data
#   .\build.ps1 -RefreshNames also re-download the official RSNA and RadElement titles
# Rule and source formats are in library\recommendations.txt and library\guides.txt.
# One template per line:  id|MODALITY|English name|French name|need|hint|#Heading: items#Heading: items|scale wording|sources
param([switch]$RefreshNames)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$lib = Join-Path $root 'library'; $data = Join-Path $root 'data'
New-Item -ItemType Directory -Force $data | Out-Null
$utf8 = New-Object Text.UTF8Encoding($false)
# The page looks up concepts and source keys with case-sensitive JavaScript keys.
function New-KeyTable { [Collections.Hashtable]::new([StringComparer]::Ordinal) }
function Read-Lines($path) { [IO.File]::ReadAllLines($path, [Text.Encoding]::UTF8) | Where-Object { $_.Trim() -and -not $_.StartsWith('# ') } }
function Format-Json([string]$s) { '"' + $s.Trim().Replace('\', '\\').Replace('"', '\"').Replace("`t", ' ') + '"' }
function Save-Records($name, $records) { [IO.File]::WriteAllText((Join-Path $data $name), "[`n" + ($records -join ",`n") + "`n]`n", $utf8); "{0}: {1} records" -f $name, @($records).Count }

# ---------- templates ----------
$modalities = 'XR', 'CT', 'MR', 'US', 'MG', 'FL', 'NM', 'IR', 'DX', 'OT'
$problems = @(); $seen = @{}; $used = New-KeyTable; $conceptsUsed = New-KeyTable; $templates = @(); $levels = @{ 1 = 0; 2 = 0; 3 = 0 }
foreach ($file in Get-ChildItem (Join-Path $lib 'templates') -Filter *.txt | Sort-Object Name) {
  foreach ($line in Read-Lines $file.FullName) {
    $p = $line.Split('|')
    if ($p.Count -ne 9) { $problems += "$($file.Name): expected 9 fields, found $($p.Count): $($p[0])"; continue }
    $id = $p[0].Trim()
    if ($seen[$id]) { $problems += "duplicate id $id" }; $seen[$id] = $true
    if ($modalities -cnotcontains $p[1]) { $problems += "$id has unknown modality $($p[1])" }
    foreach ($c in (($p[4] + ' ' + $p[5]) -split '[\s/]+')) { if ($c) { $conceptsUsed[$c] = $id } }
    $sections = foreach ($s in $p[6].TrimStart('#').Split('#')) {
      $i = $s.IndexOf(': ')
      if ($i -lt 1 -or -not $s.Substring(0, $i).Trim() -or -not $s.Substring($i + 2).Trim()) { $problems += "$id section without items: $s"; continue }
      '[' + (Format-Json $s.Substring(0, $i)) + ',' + (Format-Json $s.Substring($i + 2)) + ']'
    }
    # 1 = adapted from an RSNA template, 2 = guided by a published standard, 3 = own checklist (links are related reading)
    $refs = @(); $level = 3
    foreach ($r in $p[8].Split(',')) {
      $r = $r.Trim() -replace '^G:', ''
      if (-not $r -or $r -eq 'S') { continue }
      $refs += $r; $used[$r] = $id
      if ($r -match '^R\d+$') { $level = 1 } elseif ($level -gt 2 -and $r -notmatch '^(E|acr)\d+$') { $level = 2 }
    }
    $levels[$level]++
    $templates += '{"id":' + (Format-Json $id) + ',"m":"' + $p[1] + '","en":' + (Format-Json $p[2]) + ',"fr":' + (Format-Json $p[3]) + ',"need":' + (Format-Json $p[4]) + ',"hint":' + (Format-Json $p[5]) + ',"s":[' + ($sections -join ',') + '],"scale":' + (Format-Json $p[7]) + ',"lv":' + $level + ',"ref":[' + (($refs | ForEach-Object { Format-Json $_ }) -join ',') + ']}'
  }
}

# ---------- concepts ----------
$concepts = @(); $known = New-KeyTable
foreach ($line in Read-Lines (Join-Path $lib 'concepts.txt')) {
  $i = $line.IndexOf('=')
  if ($i -lt 1) { $problems += "invalid concept $line"; continue }
  $name = $line.Substring(0, $i).Trim()
  if ($known[$name]) { $problems += "duplicate concept $name" }; $known[$name] = $true
  if (-not $conceptsUsed[$name]) { $problems += "concept $name is not used by any template" }
  $words = $line.Substring($i + 1).Split(',') | ForEach-Object { $_.Trim() } | Where-Object { $_ } | Select-Object -Unique
  if (-not $words) { $problems += "concept $name has no words" }
  $concepts += '{"n":' + (Format-Json $name) + ',"a":[' + (($words | ForEach-Object { Format-Json $_ }) -join ',') + ']}'
}
foreach ($c in $conceptsUsed.Keys) { if (-not $known[$c]) { $problems += "concept $c (used by $($conceptsUsed[$c])) is missing from concepts.txt" } }

# ---------- follow-up guidance ----------
$rules = @(); $ruleIds = @{}; $ruleSources = New-KeyTable
foreach ($line in Read-Lines (Join-Path $lib 'recommendations.txt')) {
  $p = $line.Split('|') | ForEach-Object { $_.Trim() }
  if ($p.Count -ne 6) { $problems += "recommendations.txt: expected 6 fields: $line"; continue }
  $id, $title, $words, $advice, $basis, $keys = $p
  if ($id -cnotmatch '^[a-z0-9]+(-[a-z0-9]+)*$' -or $id -eq 'practice' -or $ruleIds[$id]) { $problems += "invalid or duplicate rule id $id" }
  $ruleIds[$id] = $true
  if (-not $title -or -not $advice -or $words -notmatch '^[\p{L}\d]+([;+][\p{L}\d]+)*$') { $problems += "$id needs a title, valid triggers and guidance" }
  if ($basis -cnotmatch '^[GSP]$' -or ($basis -ne 'P' -and -not $keys)) { $problems += "$id needs a valid basis and sources" }
  $refs = @()
  if ($keys) {
    foreach ($key in $keys.Split(',')) {
      $r = $key.Trim()
      if (-not $r -or $refs -contains $r) { $problems += "$id has an empty or duplicate source" }
      $refs += $r; $used[$r] = $id; $ruleSources[$r] = $id
    }
  }
  $rules += '{"k":' + (Format-Json $id) + ',"t":' + (Format-Json $title) + ',"w":' + (Format-Json $words) + ',"r":' + (Format-Json $advice) + ',"b":' + (Format-Json $basis) + ',"ref":[' + (($refs | ForEach-Object { Format-Json $_ }) -join ',') + ']}'
}
if (-not $rules.Count) { $problems += 'No recommendations found' }

# ---------- sources ----------
$namesFile = Join-Path $lib 'official-names.txt'
if ($RefreshNames) {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  $web = New-Object Net.WebClient; $web.Encoding = [Text.Encoding]::UTF8
  $names = @{}
  foreach ($t in ($web.DownloadString('https://api3.rsna.org/radreport/v1/templates') | ConvertFrom-Json).DATA) { $names["R$($t.template_id)"] = $t.title }
  foreach ($m in [regex]::Matches($web.DownloadString('https://api3.rsna.org/radelement/v1/sets'), '"id"\s*:\s*"RDES(\d+)"\s*,\s*"name"\s*:\s*"([^"]*)"')) { $names["E$($m.Groups[1].Value)"] = $m.Groups[2].Value.Replace('\/', '/') }
  $out = $used.Keys | Where-Object { $_ -match '^[RE]\d+$' } | Sort-Object { $_.Substring(0, 1) }, { [int]$_.Substring(1) } | ForEach-Object { "$_|" + ([string]$names[$_] -replace '\s+', ' ').Trim() }
}
$label = New-KeyTable; $url = New-KeyTable
$titles = if ($RefreshNames) { $out } else { Read-Lines $namesFile }
foreach ($line in $titles) {
  $k, $n = $line.Split('|')
  if ($k -cnotmatch '^[RE]\d+$' -or $label[$k] -or -not ([string]$n).Trim() -or $line.Split('|').Count -ne 2) { $problems += "invalid or duplicate official name $k"; continue }
  if ($k[0] -eq 'R') { $label[$k] = "RSNA template: $n"; $url[$k] = 'https://radreport.org/home/' + $k.Substring(1) }
  else { $label[$k] = "RadElement set: $n"; $url[$k] = 'https://radelement.org/home/sets/set/RDES' + $k.Substring(1) }
}
$guides = New-KeyTable
foreach ($line in Read-Lines (Join-Path $lib 'guides.txt')) {
  $k, $n, $u = $line.Split('|')
  if ($line.Split('|').Count -ne 3 -or -not $k.Trim() -or $label[$k] -or -not $n.Trim() -or
      ($u -cnotmatch '^https://\S+$' -and !($u -ceq 'acr' -and $k -cmatch '^acr\d+$'))) { $problems += "invalid or duplicate guide $k"; continue }
  $guides[$k] = $true
  $label[$k] = $n
  $url[$k] = if ($u -eq 'acr') { 'https://gravitas.acr.org/PPTS/GetDocumentView?docId=' + $k.Substring(3) } else { $u }
}
foreach ($key in $ruleSources.Keys) { if (-not $guides[$key]) { $problems += "$($ruleSources[$key]) needs source $key in guides.txt" } }
$sources = foreach ($k in $used.Keys | Sort-Object) { if (-not $label[$k]) { $problems += "source $k (used by $($used[$k])) has no label" } else { '{"k":' + (Format-Json $k) + ',"label":' + (Format-Json $label[$k]) + ',"url":' + (Format-Json $url[$k]) + '}' } }

if ($problems) { $problems | ForEach-Object { Write-Warning $_ }; throw "$(@($problems).Count) problem(s). Nothing was written." }
if ($RefreshNames) { [IO.File]::WriteAllLines($namesFile, [string[]]$out, $utf8) }
Save-Records 'templates.json' $templates
Save-Records 'concepts.json' $concepts
Save-Records 'recommendations.json' $rules
Save-Records 'sources.json' $sources
$helper = Join-Path $root 'helper.ps1'
if (Test-Path -LiteralPath $helper) {
  $code = [IO.File]::ReadAllText($helper).Replace("`r`n", "`n")
  if ($code -cmatch '[^\x09\x0A\x20-\x7E]') { throw 'helper.ps1 must stay plain ASCII.' }
  Save-Records 'helper.json' ($code.TrimEnd().Split("`n") | ForEach-Object { '"' + $_.Replace('\', '\\').Replace('"', '\"').Replace("`t", '\t') + '"' })
}
"from an RSNA template: $($levels[1]); guided by a published standard: $($levels[2]); own checklist: $($levels[3])"
