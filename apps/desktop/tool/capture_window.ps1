# Launches a built QChat runner, waits for its first frame and saves a PNG of
# the window so the real native rendering can be inspected (the widget tests
# only prove the Flutter tree builds).
#
#   pwsh tool/capture_window.ps1 -Exe build/windows/x64/runner/Release/qchat_desktop.exe -Out build/ci/main.png
#   pwsh tool/capture_window.ps1 -Exe ... -Out build/ci/main-opaque.png -GlassOff
#
# -GlassOff sets QCHAT_GLASS=off for the child process, which paints an opaque
# background instead of Mica/acrylic. It is the diagnostic fallback for
# machines that cannot composite the glass effect.
param(
  [Parameter(Mandatory = $true)][string]$Exe,
  [Parameter(Mandatory = $true)][string]$Out,
  [int]$Wait = 10,
  [switch]$GlassOff
)

$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public struct RECT { public int Left, Top, Right, Bottom; }
public class QChatCapture {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, IntPtr pid);
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(int a, int b, bool attach);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
}
"@

[QChatCapture]::SetProcessDPIAware() | Out-Null

if (-not (Test-Path $Exe)) { throw "runner not found: $Exe" }
$Exe = (Resolve-Path $Exe).Path
$directory = Split-Path -Parent $Out
if ($directory) { New-Item -ItemType Directory -Force -Path $directory | Out-Null }

if ($GlassOff) { $env:QCHAT_GLASS = 'off' } else { Remove-Item Env:QCHAT_GLASS -ErrorAction SilentlyContinue }

$process = Start-Process -FilePath $Exe -PassThru
try {
  Start-Sleep -Seconds $Wait
  $process.Refresh()
  if ($process.HasExited) { throw "qchat_desktop.exe exited with code $($process.ExitCode)" }

  $handle = $process.MainWindowHandle
  for ($i = 0; $i -lt 15 -and $handle -eq [IntPtr]::Zero; $i++) {
    Start-Sleep -Seconds 1
    $process.Refresh()
    $handle = $process.MainWindowHandle
  }
  if ($handle -eq [IntPtr]::Zero) { throw 'the runner never exposed a main window' }

  # Focus is best effort: a locked or headless session rejects it, and the
  # pixels are still readable.
  $foreground = [QChatCapture]::GetForegroundWindow()
  $foregroundThread = [QChatCapture]::GetWindowThreadProcessId($foreground, [IntPtr]::Zero)
  $ownThread = [QChatCapture]::GetCurrentThreadId()
  [QChatCapture]::AttachThreadInput($foregroundThread, $ownThread, $true) | Out-Null
  [QChatCapture]::ShowWindow($handle, 9) | Out-Null
  [QChatCapture]::SetForegroundWindow($handle) | Out-Null
  [QChatCapture]::AttachThreadInput($foregroundThread, $ownThread, $false) | Out-Null
  Start-Sleep -Seconds 3

  $rect = New-Object RECT
  [QChatCapture]::GetWindowRect($handle, [ref]$rect) | Out-Null
  $width = $rect.Right - $rect.Left
  $height = $rect.Bottom - $rect.Top
  if ($width -le 0 -or $height -le 0) { throw "bad window rect: $width x $height" }

  $bitmap = New-Object System.Drawing.Bitmap($width, $height)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.CopyFromScreen(
    $rect.Left, $rect.Top, 0, 0,
    (New-Object System.Drawing.Size($width, $height))
  )
  $graphics.Dispose()
  $bitmap.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
  $bitmap.Dispose()

  Write-Host "captured $Out ($width x $height)"
}
finally {
  if (-not $process.HasExited) { Stop-Process -Id $process.Id -Force }
}
