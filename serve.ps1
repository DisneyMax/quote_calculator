param([ValidateRange(1024, 65535)][int]$Port = 8765)

$ErrorActionPreference = 'Stop'
function Write-CustomerPdf($context) {
    $request = $context.Request
    $response = $context.Response
    if ($request.Headers['Origin'] -ne "http://localhost:$Port" -or
        $request.ContentType -ne 'application/json' -or $request.ContentLength64 -le 0 -or
        $request.ContentLength64 -gt 24MB) {
        $response.StatusCode = 403
        return
    }
    $worker = New-Object System.Diagnostics.Process
    $buffer = New-Object System.IO.MemoryStream
    try {
        $worker.StartInfo.FileName = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
        $worker.StartInfo.WorkingDirectory = $PSScriptRoot
        $worker.StartInfo.Arguments = 'server/customer-pdf.mjs'
        $worker.StartInfo.UseShellExecute = $false
        $worker.StartInfo.CreateNoWindow = $true
        $worker.StartInfo.RedirectStandardInput = $true
        $worker.StartInfo.RedirectStandardOutput = $true
        [void]$worker.Start()
        $copy = $worker.StandardOutput.BaseStream.CopyToAsync($buffer)
        $request.InputStream.CopyTo($worker.StandardInput.BaseStream)
        $worker.StandardInput.Close()
        if (-not $worker.WaitForExit(45000)) {
            $worker.Kill()
            throw 'PDF generation timed out.'
        }
        $copy.GetAwaiter().GetResult() | Out-Null
        if ($worker.ExitCode -ne 0 -or $buffer.Length -eq 0) { throw 'PDF generation failed.' }
        $response.ContentType = 'application/pdf'
        $response.Headers['Cache-Control'] = 'no-store'
        $response.ContentLength64 = $buffer.Length
        $buffer.WriteTo($response.OutputStream)
    } catch {
        $response.StatusCode = 500
    } finally {
        $worker.Dispose()
        $buffer.Dispose()
    }
}
$files = @{
    '/' = 'index.html'
    '/help.html' = 'help.html'
    '/help.mjs' = 'help.mjs'
    '/DACHA_CRAFT_CALCULATOR_USER_GUIDE.md' = 'DACHA_CRAFT_CALCULATOR_USER_GUIDE.md'
    '/index.html' = 'index.html'
    '/styles.css' = 'styles.css'
    '/assets/dacha-craft-logo.jpg' = 'assets/dacha-craft-logo.jpg'
    '/unquoted.mjs' = 'unquoted.mjs'
    '/banking.mjs' = 'banking.mjs'
    '/bank-ui.mjs' = 'bank-ui.mjs'
    '/business.mjs' = 'business.mjs'
    '/app.mjs' = 'app.mjs'
    '/workspace-store.mjs' = 'workspace-store.mjs'
    '/books.mjs' = 'books.mjs'
    '/forecast.mjs' = 'forecast.mjs'
    '/production.mjs' = 'production.mjs'
    '/catalog.mjs' = 'catalog.mjs'
    '/calendar.mjs' = 'calendar.mjs'
    '/receipt-mail.mjs' = 'receipt-mail.mjs'
    '/quote.mjs' = 'quote.mjs'
    '/material-import.mjs' = 'material-import.mjs'
    '/inventory.mjs' = 'inventory.mjs'
    '/pdf-order-text.mjs' = 'pdf-order-text.mjs'
    '/vendor/pdfjs/pdf.min.mjs' = 'vendor/pdfjs/pdf.min.mjs'
    '/vendor/pdfjs/pdf.worker.min.mjs' = 'vendor/pdfjs/pdf.worker.min.mjs'
    '/examples/luggage-tag-data.mjs' = 'examples/luggage-tag-data.mjs'
}
foreach ($route in '/dashboard','/settings','/today','/products','/quote','/quotes','/materials','/shop-rates','/customers','/bookkeeping','/plan','/plan/calendar') {
    $files[$route] = 'index.html'
}
$types = @{
    '.md' = 'text/plain; charset=utf-8'
    '.html' = 'text/html; charset=utf-8'
    '.css' = 'text/css; charset=utf-8'
    '.jpg' = 'image/jpeg'
    '.mjs' = 'text/javascript; charset=utf-8'
}
$listener = [System.Net.HttpListener]::new()
$url = "http://localhost:${Port}/"
$listener.Prefixes.Add($url)
try {
    $listener.Start()
    Write-Host "Local preview: $url"
    while ($listener.IsListening) {
        $context = $listener.GetContext()
        try {
            $path = $context.Request.Url.AbsolutePath
            $file = $files[$path]
            if ($path -cmatch '^/quotes/[^/]+$') { $file = 'index.html' }
            if ($path -eq '/customer.pdf' -and $context.Request.HttpMethod -eq 'POST') {
                Write-CustomerPdf $context
            } elseif ($context.Request.HttpMethod -ne 'GET') {
                $context.Response.StatusCode = 405
            } elseif ($null -eq $file) {
                $context.Response.StatusCode = 404
            } else {
                $content = [System.IO.File]::ReadAllBytes((Join-Path $PSScriptRoot $file))
                $context.Response.ContentType = $types[[System.IO.Path]::GetExtension($file)]
                $context.Response.Headers['Cache-Control'] = 'no-store'
                $context.Response.ContentLength64 = $content.Length
                $context.Response.OutputStream.Write($content, 0, $content.Length)
            }
        } catch [System.Net.HttpListenerException] {
            # A browser can cancel an in-flight request during a reload.
        } finally {
            $context.Response.Close()
        }
    }
} finally {
    $listener.Close()
}
