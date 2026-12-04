$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$utf8=[Text.UTF8Encoding]::new($false)
[Console]::InputEncoding=$utf8
[Console]::OutputEncoding=$utf8
while($null -ne ($line=[Console]::ReadLine())) {
 $request=$null
 try {
  $request=ConvertFrom-Json -InputObject $line
  $photoshop=$null
  try {$photoshop=[Runtime.InteropServices.Marshal]::GetActiveObject('Photoshop.Application')} catch {}
  if($null -eq $photoshop -and $request.launch -eq $true){$photoshop=New-Object -ComObject Photoshop.Application;$photoshop.Visible=$true}
  if($null -eq $photoshop){$result=@{ok=$false;code='not-running';message='Photoshop is not running.'}}
  else {$value=$photoshop.DoJavaScript([string]$request.source);$result=ConvertFrom-Json -InputObject ([string]$value)}
  $response=@{id=$request.id;result=$result}
 }catch {$response=@{id=$request.id;result=@{ok=$false;code='automation-error';message='Photoshop did not accept the script request.'}}}
 [Console]::WriteLine((ConvertTo-Json -InputObject $response -Compress -Depth 14))
}
