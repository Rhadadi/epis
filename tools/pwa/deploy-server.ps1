# Run on the configured Windows home server after copying epis-pwa-service.tar to C:\sites.
param([switch]$UseLoadedImage)
$ErrorActionPreference = 'Stop'
$target = 'C:\sites\epis-api'
New-Item -ItemType Directory -Force -Path $target | Out-Null
tar -xf C:\sites\epis-pwa-service.tar -C $target
if ($LASTEXITCODE -ne 0) { throw 'Service archive extraction failed.' }
Set-Location $target
# An SSH session cannot use Docker Desktop's interactive Windows credential helper.
# Pull this public image with a process-local empty registry configuration instead.
# Preserve the existing daemon endpoint and leave the user's Docker settings alone.
$dockerEndpoint = docker context inspect --format '{{.Endpoints.docker.Host}}'
if ($LASTEXITCODE -ne 0) { throw 'Could not resolve the Docker daemon endpoint.' }
$publicConfig=Join-Path $target '.docker-public'
New-Item -ItemType Directory -Force -Path $publicConfig | Out-Null
[IO.File]::WriteAllText((Join-Path $publicConfig 'config.json'),'{"auths":{}}')
$env:DOCKER_HOST=$dockerEndpoint.Trim()
$env:DOCKER_CONFIG=$publicConfig
$ErrorActionPreference = 'Continue'
if ($UseLoadedImage) { docker compose -p epis-study up -d --no-build --pull never }
else { docker compose -p epis-study up -d --build }
$dockerResult = $LASTEXITCODE
$ErrorActionPreference = 'Stop'
if ($dockerResult -ne 0) { throw 'Service build failed; Caddy has not been changed.' }

$ready = $false
for ($attempt=0; $attempt -lt 25; $attempt++) {
    try {
        $health = Invoke-RestMethod http://127.0.0.1:9031/v1/health -TimeoutSec 3
        if ($health.ok) { $ready=$true; break }
    } catch { Start-Sleep -Seconds 2 }
}
if (-not $ready) { throw 'Study service did not become ready; Caddy has not been changed.' }

$path = 'C:\caddy\Caddyfile'
$original = [IO.File]::ReadAllText($path)
$initialHash = (Get-FileHash $path -Algorithm SHA256).Hash
$site=[regex]::Match($original,'(?ms)^booksumm\.duckdns\.org\s*\{.*?^\}')
if (-not $site.Success) { throw 'Expected Booksumm host block not found. Caddy left unchanged.' }
if ($site.Value.Contains('/epis-api/*')) {
    Write-Output 'Study service updated; existing Epis route retained.'
    exit 0
}
$proxyPattern='(?m)^([ \t]*)reverse_proxy[ \t]+127\.0\.0\.1:9010[ \t]*\r?$'
$proxies=[regex]::Matches($site.Value,$proxyPattern)
if ($proxies.Count -ne 1) {
    throw 'Expected booksumm proxy not found exactly once. Existing Caddy configuration left unchanged.'
}
$proxy=$proxies[0]
$indent=$proxy.Groups[1].Value
$route = $indent+"handle_path /epis-api/* {`r`n"+$indent+"`treverse_proxy 127.0.0.1:9031`r`n"+$indent+"}`r`n"
$hostBlock=$site.Value.Insert($proxy.Index,$route)
$candidate=$original.Remove($site.Index,$site.Length).Insert($site.Index,$hostBlock)
$encoding = New-Object Text.UTF8Encoding($false)
$candidatePath = 'C:\caddy\Caddyfile.epis-candidate'
[IO.File]::WriteAllText($candidatePath,$candidate,$encoding)

# Reuse the existing server's environment; never print credentials or save them in source.
foreach ($match in [regex]::Matches($original,'\{env\.([A-Za-z0-9_]+)\}')) {
    $name=$match.Groups[1].Value
    $value=[Environment]::GetEnvironmentVariable($name)
    if (-not $value) { $value=[Environment]::GetEnvironmentVariable($name,'Machine') }
    if (-not $value) { $value=[Environment]::GetEnvironmentVariable($name,'User') }
    if (-not $value -and $name -eq 'DUCKDNS_TOKEN') { $value=([IO.File]::ReadAllText('C:\caddy\duckdns.token')).Trim() }
    if (-not $value) { throw "Missing server environment variable: $name. Caddy left unchanged." }
    [Environment]::SetEnvironmentVariable($name,$value)
}
$ErrorActionPreference='Continue'
& C:\caddy\caddy.exe validate --config $candidatePath --adapter caddyfile *> C:\caddy\epis-validate.log
$valid=$LASTEXITCODE
$ErrorActionPreference='Stop'
if ($valid -ne 0) { throw 'Candidate Caddy validation failed. Original configuration left unchanged.' }
if ((Get-FileHash $path -Algorithm SHA256).Hash -ne $initialHash) { throw 'Caddy was edited during deployment. No configuration was replaced.' }
$backup='C:\caddy\Caddyfile.bak-epis-pwa-'+(Get-Date -Format yyyyMMdd-HHmmss)
Copy-Item $path $backup
Copy-Item $candidatePath $path -Force
$ErrorActionPreference='Continue'
& C:\caddy\caddy.exe reload --config $path --adapter caddyfile *> C:\caddy\epis-reload.log
$reloaded=$LASTEXITCODE
$ErrorActionPreference='Stop'
if ($reloaded -ne 0) {
    Copy-Item $backup $path -Force
    $ErrorActionPreference='Continue'
    & C:\caddy\caddy.exe reload --config $path --adapter caddyfile *> C:\caddy\epis-rollback.log
    throw 'Caddy reload failed; the previous configuration was restored.'
}
Write-Output 'Epis study service deployed. Existing Booksumm app retained. Caddy backup:'
Write-Output $backup
Write-Output ('Service version: '+$health.version)
