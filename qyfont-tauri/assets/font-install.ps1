param(
  [Parameter(Mandatory = $true)][string]$Source,
  [Parameter(Mandatory = $true)][string]$FileName,
  [Parameter(Mandatory = $true)][string]$RegistryName
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)

$sourcePath = [IO.Path]::GetFullPath($Source)
if (-not (Test-Path -LiteralPath $sourcePath -PathType Leaf)) {
  throw "字体源文件不存在：$sourcePath"
}
$extension = [IO.Path]::GetExtension($FileName).ToLowerInvariant()
if ($extension -notin @('.ttf', '.otf', '.ttc', '.otc')) {
  throw "不支持的字体扩展名：$extension"
}

$fontDir = Join-Path $env:LOCALAPPDATA 'Microsoft\Windows\Fonts'
New-Item -ItemType Directory -Path $fontDir -Force | Out-Null
$destination = Join-Path $fontDir $FileName
Copy-Item -LiteralPath $sourcePath -Destination $destination -Force

$key = 'HKCU:\Software\Microsoft\Windows NT\CurrentVersion\Fonts'
if (-not (Test-Path $key)) {
  New-Item -Path $key -Force | Out-Null
}
New-ItemProperty -Path $key -Name $RegistryName -Value $FileName -PropertyType String -Force | Out-Null

if (-not ('QYFontNative' -as [type])) {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class QYFontNative {
  [DllImport("gdi32.dll", CharSet = CharSet.Unicode)]
  public static extern int AddFontResourceEx(string lpFileName, uint fl, IntPtr pdv);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint Msg, UIntPtr wParam, IntPtr lParam, uint fuFlags, uint uTimeout, out UIntPtr lpdwResult);
}
'@
}
[void][QYFontNative]::AddFontResourceEx($destination, 0, [IntPtr]::Zero)
$result = [UIntPtr]::Zero
[void][QYFontNative]::SendMessageTimeout([IntPtr]0xffff, 0x001D, [UIntPtr]::Zero, [IntPtr]::Zero, 0x0002, 1000, [ref]$result)

[pscustomobject]@{ destination = $destination; registryName = $RegistryName; fileName = $FileName } | ConvertTo-Json -Compress
