# TabPulse setup check.
# Validates the unpacked extension, copies this folder's path to the clipboard,
# opens the folder in Explorer, and prints the install steps.
# Run with: powershell -ExecutionPolicy Bypass -File .\setup.ps1

param(
  [switch]$NoOpen
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$failures = New-Object System.Collections.Generic.List[string]
$warnings = New-Object System.Collections.Generic.List[string]

function Ok([string]$message) {
  Write-Host "  [OK]   $message" -ForegroundColor Green
}
function Fail([string]$message) {
  $script:failures.Add($message)
  Write-Host "  [FAIL] $message" -ForegroundColor Red
}
function Warn([string]$message) {
  $script:warnings.Add($message)
  Write-Host "  [WARN] $message" -ForegroundColor Yellow
}

Write-Host ''
Write-Host 'TabPulse setup check' -ForegroundColor Cyan
Write-Host "Folder: $root"
Write-Host ''

# ---------------------------------------------------------------- manifest ---
$manifestPath = Join-Path $root 'manifest.json'
if (-not (Test-Path -LiteralPath $manifestPath)) {
  Fail 'manifest.json is missing'
  $manifest = $null
} else {
  try {
    $manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
    Ok "manifest.json parses (version $($manifest.version))"
  } catch {
    Fail "manifest.json is not valid JSON: $($_.Exception.Message)"
    $manifest = $null
  }
}

if ($manifest) {
  if ($manifest.manifest_version -eq 3) {
    Ok 'Manifest V3'
  } else {
    Fail "manifest_version should be 3, found '$($manifest.manifest_version)'"
  }

  $permissions = @($manifest.permissions | Sort-Object)
  if (($permissions -join ',') -eq 'tabGroups,tabs') {
    Ok 'Permissions are exactly: tabs, tabGroups'
  } else {
    Fail "Unexpected permissions: $($permissions -join ', ')"
  }

  if ($manifest.host_permissions -or $manifest.optional_host_permissions) {
    Fail 'Host permissions are not allowed in this build'
  } else {
    Ok 'No host permissions'
  }

  if ($manifest.background) {
    Fail 'A background service worker is not expected in this build'
  } else {
    Ok 'No background service worker'
  }

  $referenced = @()
  if ($manifest.action.default_popup) { $referenced += $manifest.action.default_popup }
  if ($manifest.action.default_icon) { $referenced += $manifest.action.default_icon.PSObject.Properties.Value }
  if ($manifest.icons) { $referenced += $manifest.icons.PSObject.Properties.Value }

  $missingRefs = @($referenced | Where-Object { -not (Test-Path -LiteralPath (Join-Path $root $_)) } | Select-Object -Unique)
  if ($missingRefs.Count -eq 0) {
    Ok 'Every file referenced by the manifest exists'
  } else {
    Fail "Manifest references missing files: $($missingRefs -join ', ')"
  }
}

# ------------------------------------------------------------------- icons ---
Add-Type -AssemblyName System.Drawing
$iconSizes = @{ 'icons/icon16.png' = 16; 'icons/icon48.png' = 48; 'icons/icon128.png' = 128 }
$iconResults = @()
foreach ($icon in $iconSizes.GetEnumerator()) {
  $path = Join-Path $root $icon.Key
  if (-not (Test-Path -LiteralPath $path)) {
    Fail "$($icon.Key) is missing"
    continue
  }
  try {
    $bytes = [System.IO.File]::ReadAllBytes($path)
    $signature = [System.Text.Encoding]::ASCII.GetString($bytes, 1, 3)
    if ($signature -ne 'PNG') {
      Fail "$($icon.Key) is not a PNG"
      continue
    }
    $image = [System.Drawing.Image]::FromFile($path)
    $width = $image.Width
    $height = $image.Height
    $image.Dispose()
    if ($width -eq $icon.Value -and $height -eq $icon.Value) {
      $iconResults += "$width"
    } else {
      Fail "$($icon.Key) is ${width}x${height}, expected $($icon.Value)x$($icon.Value)"
    }
  } catch {
    Fail "$($icon.Key) could not be read: $($_.Exception.Message)"
  }
}
if ($iconResults.Count -eq 3) {
  Ok "Icons are valid PNGs at 16x16, 48x48, 128x128"
}

# ------------------------------------------------------------------- files ---
$requiredFiles = @(
  'utils/tabEngine.js',
  'popup/popup.html',
  'popup/popup.css',
  'popup/popup.js',
  'dashboard/dashboard.html',
  'dashboard/dashboard.css',
  'dashboard/dashboard.js'
)

foreach ($relative in $requiredFiles) {
  $path = Join-Path $root $relative
  if (-not (Test-Path -LiteralPath $path)) {
    Fail "$relative is missing"
  } elseif ((Get-Item -LiteralPath $path).Length -eq 0) {
    Fail "$relative is empty"
  }
}
if ($failures.Count -eq 0) {
  Ok 'Engine, popup and dashboard files are present'
}

# ------------------------------------------------------------------ report ---
Write-Host ''
if ($failures.Count -gt 0) {
  Write-Host "Setup check failed with $($failures.Count) problem(s):" -ForegroundColor Red
  foreach ($failure in $failures) { Write-Host "  - $failure" -ForegroundColor Red }
  Write-Host ''
  Write-Host 'Fix the problems above, then run Setup.cmd again.' -ForegroundColor Red
  exit 1
}

if ($warnings.Count -gt 0) {
  Write-Host "$($warnings.Count) warning(s):" -ForegroundColor Yellow
  foreach ($warning in $warnings) { Write-Host "  - $warning" -ForegroundColor Yellow }
  Write-Host ''
}

try {
  Set-Clipboard -Value $root
  Write-Host 'Copied the folder path to your clipboard.' -ForegroundColor Cyan
} catch {
  Warn 'Could not copy the path to the clipboard; copy it manually from above.'
}

if (-not $NoOpen) {
  Write-Host 'Opening the folder in Explorer...' -ForegroundColor Cyan
  Start-Process explorer.exe -ArgumentList $root | Out-Null
}

Write-Host ''
Write-Host 'Next steps:' -ForegroundColor White
Write-Host '  1. Open  chrome://extensions'
Write-Host '  2. Turn on Developer mode (top-right)'
Write-Host '  3. Click Load unpacked, then paste the path (Ctrl+V) and press Enter'
Write-Host '  4. Click the puzzle-piece icon and pin TabPulse'
Write-Host ''
Write-Host 'Then click the TabPulse icon to open the popup.' -ForegroundColor Green
Write-Host 'Full usage guide: README.md' -ForegroundColor DarkGray
Write-Host ''
exit 0
