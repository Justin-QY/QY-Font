$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$utf8=[Text.UTF8Encoding]::new($false)
[Console]::InputEncoding=$utf8
[Console]::OutputEncoding=$utf8
while($null -ne ($line=[Console]::ReadLine())) {
 $request=$null
 try {
  $request=ConvertFrom-Json -InputObject $line
  $illustrator=$null
  try {$illustrator=[Runtime.InteropServices.Marshal]::GetActiveObject('Illustrator.Application')} catch {}
  if($null -eq $illustrator -and $request.launch -eq $true){$illustrator=New-Object -ComObject Illustrator.Application}
  if($null -eq $illustrator){$result=@{ok=$false;code='not-running';message='Illustrator is not running.'}}
  else {if($request.launch -eq $true){$null=$illustrator.DoJavaScript("BridgeTalk.bringToFront('illustrator');")};$value=$illustrator.DoJavaScript([string]$request.source);$result=ConvertFrom-Json -InputObject ([string]$value)}
  $response=@{id=$request.id;result=$result}
 }catch {$response=@{id=$request.id;result=@{ok=$false;code='automation-error';message='Illustrator did not accept the script request.'}}}
 [Console]::WriteLine((ConvertTo-Json -InputObject $response -Compress -Depth 14))
}
