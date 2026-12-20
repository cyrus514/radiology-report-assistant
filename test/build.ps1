# Exercise the builder in an isolated copy with a tiny library.
$ErrorActionPreference = 'Stop'
$dir = Join-Path $PSScriptRoot ([guid]::NewGuid().ToString())
$lib = Join-Path $dir 'library'
$build = Join-Path $dir 'build.ps1'
$base = @{
  'templates\sample.txt' = 'sample|CT|Chest|Thorax|chest||#Lungs: findings#Bones: findings||G:guide'
  'concepts.txt' = 'chest=chest, thorax'
  'guides.txt' = 'guide|Source|https://example.org/'
  'official-names.txt' = 'R1|Template'
  'recommendations.txt' = 'rule|Title|test|Guidance|G|guide'
}
$failed = @()
function Test-Build($file, $value) {
  $path = Join-Path $lib $file
  Set-Content -LiteralPath $path -Value $value -Encoding UTF8
  try {
    & $build 3>$null | Out-Null
    $script:failed += $value
  } catch {
    if ($_.Exception.Message -notlike '*problem(s)*') { throw }
  } finally { Set-Content -LiteralPath $path -Value $base[$file] -Encoding UTF8 }
}
try {
  New-Item -ItemType Directory -Path (Join-Path $lib 'templates') -Force | Out-Null
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot '..\build.ps1') -Destination $build
  foreach ($key in $base.Keys) { Set-Content -LiteralPath (Join-Path $lib $key) -Value $base[$key] -Encoding UTF8 }
  & $build | Out-Null
  Test-Build 'recommendations.txt' 'rule|Title|test|Guidance|G|GUIDE'
  Test-Build 'recommendations.txt' 'rule|Title|test|Guidance|G|R1'
  Test-Build 'guides.txt' 'guide|Source|acr'
  Test-Build 'guides.txt' 'guide|Source|https://example.org/|extra'
  Test-Build 'guides.txt' 'guide|   |https://example.org/'
  Test-Build 'official-names.txt' "R1|Template`nR1|Other"
  Test-Build 'concepts.txt' 'Chest=chest'
  Test-Build 'concepts.txt' 'chest='
  Test-Build 'templates\sample.txt' ($base['templates\sample.txt'].Replace('|CT|','|ct|'))
  Test-Build 'templates\sample.txt' ($base['templates\sample.txt'].Replace('Lungs: findings','Lungs: '))
  if ($failed) { throw "Accepted invalid input $($failed -join ', ')" }
  'Build checks passed'
} finally {
  if ((Split-Path -Parent ([IO.Path]::GetFullPath($dir))) -eq $PSScriptRoot) { Remove-Item -LiteralPath $dir -Recurse -Force }
}
