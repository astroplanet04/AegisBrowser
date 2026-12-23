param([int]$RootId,[switch]$Detail)
$ErrorActionPreference='Stop'
$processes=Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,Name,UserModeTime,KernelModeTime,CommandLine -Filter "Name='msedgewebview2.exe' OR ProcessId=$RootId"
$ids=@([uint32]$RootId)
for($i=0;$i -lt 6;$i++){
  $list=@($processes|Where-Object {$_.ParentProcessId -in $ids -and $_.ProcessId -notin $ids -and $_.Name -eq 'msedgewebview2.exe'} |Select-Object -ExpandProperty ProcessId)
  if(!$list.Count){break}
  $ids+=$list
}
$rows=@(Get-CimInstance Win32_PerfRawData_PerfProc_Process -Property IDProcess,WorkingSetPrivate,PrivateBytes |Where-Object {$_.IDProcess -in $ids})
$summary=[ordered]@{count=$rows.Count;privateRAM_MiB=[math]::Round(($rows|Measure-Object -Property WorkingSetPrivate -Sum).Sum/1MB,1);aegisRAM_MiB=[math]::Round(($rows|Where-Object IDProcess -eq $RootId).WorkingSetPrivate/1MB,1);committed_MiB=[math]::Round(($rows|Measure-Object -Property PrivateBytes -Sum).Sum/1MB,1)}
if($Detail){
  $summary.engines=@($processes|Where-Object ParentProcessId -eq $RootId).Count
  $summary.cpuSec=[math]::Round((($processes|Where-Object {$_.ProcessId -in $ids}|ForEach-Object {$_.UserModeTime+$_.KernelModeTime}|Measure-Object -Sum).Sum)/10000000,2)
  $kinds=@{}
  foreach($pidValue in $ids){
    if ($pidValue -eq $RootId){$kinds[$pidValue]='app';continue}
    $argsText=($processes|Where-Object ProcessId -eq $pidValue).CommandLine
    $kinds[$pidValue]=if ($argsText -match '--type=([a-z-]+)'){$Matches[1]}else{'main'}
  }
  $summary.mib=@($rows|Sort-Object WorkingSetPrivate -Descending|ForEach-Object {$kinds[$_.IDProcess]+':'+[math]::Round($_.WorkingSetPrivate/1MB)})
}
$summary|ConvertTo-Json -Compress
