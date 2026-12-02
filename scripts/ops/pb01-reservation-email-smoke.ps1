[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
function Get-SecretText([string]$Prompt) {
  $secure = Read-Host $Prompt -AsSecureString
  try {
    return [Net.NetworkCredential]::new('', $secure).Password
  } finally {
    $secure.Dispose()
  }
}

Write-Host 'Staging hcwojuuunylyevedibsw. Chi dung sau khi PO duyet dung mot reservation va nguoi nhan.'
if ((Read-Host 'Nhap SEND ONE PB01 de xac nhan') -cne 'SEND ONE PB01') { throw 'Dung truoc khi gui.' }

$config = $null
try {
  $sessionBytes = New-Object byte[] 32
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
  try { $rng.GetBytes($sessionBytes) } finally { $rng.Dispose() }
  $config = @{
    reservationId = (Read-Host 'UUID dat tui thu da duyet').Trim()
    recipient = (Get-SecretText 'Email nguoi nhan thu da duyet (an)').Trim()
    cutoff = (Read-Host 'UTC cutoff cho job thu, dang YYYY-MM-DDTHH:MM:SSZ').Trim()
    sessionKey = [Convert]::ToBase64String($sessionBytes).TrimEnd('=').Replace('+','-').Replace('/','_')
    publishableKey = (Get-SecretText 'Supabase Staging publishable key').Trim()
    databaseKey = (Get-SecretText 'Supabase Staging EMAIL-02 secret key').Trim()
    resendKey = (Get-SecretText 'Resend email-service key dung domain').Trim()
  }
  [Array]::Clear($sessionBytes, 0, $sessionBytes.Length)
  $config | ConvertTo-Json -Compress | node --disable-warning=ExperimentalWarning --experimental-transform-types (Join-Path $PSScriptRoot 'pb01-reservation-email-smoke.mjs')
  if ($LASTEXITCODE) { throw 'Gui thu chua duoc xac nhan. Kiem outbox va Resend truoc khi thu lai.' }
} finally {
  if ($null -ne $config) { $config.Clear() }
}
