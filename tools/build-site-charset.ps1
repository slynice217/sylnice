# Rebuilds fonts/site-charset.txt: every character the site can show, in both
# Simplified and Traditional form.
#
# The font-subset workflow uses this file as the text file for pyftsubset, so
# whatever is listed here ends up in the generated font subset. Without it,
# characters that only appear after a Simplified -> Traditional switch (or in a
# visitor comment) would be missing from the subset and the browser would fall
# back to another font for them.
#
# Run from the repository root:
#   pwsh -File tools/build-site-charset.ps1
#
# Works on Windows PowerShell 5.1 and on PowerShell 7 (ubuntu-latest runners).
# Two rules make that possible:
#   1. Every path uses forward slashes, which both accept.
#   2. The dictionary separators are control characters (U+0001, U+0002, tab).
#      PowerShell 7 compares strings culture aware, so a string that holds only
#      such a character behaves like an empty string and .NET methods receive
#      it as an empty separator. The separators are therefore handled through
#      their code points and never passed to .NET as a string.
#
# The file itself is ASCII-only, because Windows PowerShell 5.1 reads .ps1
# files as ANSI and would mangle any non-ASCII literal.
#
# A failure never breaks the build: the previous charset is kept, the error is
# written into the header of the file, and the script still exits with 0. That
# way the font subset stays valid and the reason is visible in the repository.

$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$charsetPath = Join-Path $root 'fonts/site-charset.txt'

# The file types the font-subset workflow knows how to read.
$extensions = @('.html', '.css', '.js', '.json', '.md', '.txt', '.xml', '.yml', '.yaml', '.sql')

# Directories that hold repository-maintenance files instead of pages a visitor
# loads. Their characters never reach the page, so they must not enlarge the
# font subset. fonts/ is skipped as well: fonts/site-charset.txt is this
# script's own output, and reading it back would feed the result into itself.
$skipDirs = @('.git', '.github', 'node_modules', '.agents', 'docs', 'migrations',
              'supabase', 'fonts', 'tools')

$apiBase = 'https://sylnice217.slynice217.workers.dev/api'

# Dictionary separators, handled by code point (see the note above).
$tabCode = 0x0009
$sepCode = 0x0001
$osepCode = 0x0002

# Key that marks the end of a word in the trie. It cannot collide with a
# dictionary key, which is always a single Chinese character.
$marker = '~~word~~'

function Find-Code([string]$text, [int]$code) {
    for ($i = 0; $i -lt $text.Length; $i++) {
        if ([int]$text[$i] -eq $code) { return $i }
    }
    return -1
}

function Split-ByCode([string]$text, [int]$code) {
    $parts = New-Object System.Collections.Generic.List[string]
    $sb = New-Object System.Text.StringBuilder
    foreach ($ch in $text.ToCharArray()) {
        if ([int]$ch -eq $code) {
            $parts.Add($sb.ToString())
            [void]$sb.Clear()
        }
        else {
            [void]$sb.Append($ch)
        }
    }
    $parts.Add($sb.ToString())
    return ,$parts.ToArray()
}

# ---- keep what is already known -------------------------------------------
# The header (the comment lines at the top) is preserved, the body is the
# previous coverage: a character that leaves the site today may come back
# tomorrow, and a missing glyph shows up as a fallback font in the browser.
$keep = @()
$previous = ''
if (Test-Path -LiteralPath $charsetPath) {
    $existing = [System.IO.File]::ReadAllText($charsetPath, [System.Text.Encoding]::UTF8)
    $body = @()
    foreach ($line in ($existing -split "`n")) {
        if ($line.StartsWith('#')) {
            if ($line.StartsWith('# ERROR')) { continue }
            $keep += $line
        }
        else {
            $body += $line
        }
    }
    $previous = ($body -join '')
}
if ($keep.Count -eq 0) {
    $keep = @('# Site charset: every character the site can show, Simplified and Traditional.')
}

function Write-Charset([string[]]$headerLines, [string]$content) {
    $text = (($headerLines -join "`n") + "`n" + $content)
    $enc = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($charsetPath, $text, $enc)
}

try {
    # ---- collect the files the browser can load ----------------------------

    function Get-ScannedFiles([string]$dir) {
        $result = New-Object System.Collections.Generic.List[System.IO.FileInfo]
        foreach ($item in (Get-ChildItem -LiteralPath $dir -Force -ErrorAction SilentlyContinue)) {
            if ($item.PSIsContainer) {
                if ($skipDirs -contains $item.Name) { continue }
                foreach ($nested in (Get-ScannedFiles $item.FullName)) { $result.Add($nested) }
            }
            else {
                if ($extensions -contains $item.Extension.ToLowerInvariant()) { $result.Add($item) }
            }
        }
        return ,$result
    }

    $chunks = New-Object System.Collections.Generic.List[string]
    $fileList = Get-ScannedFiles $root
    foreach ($file in $fileList) {
        try {
            $chunks.Add([System.IO.File]::ReadAllText($file.FullName, [System.Text.Encoding]::UTF8))
        }
        catch {
            Write-Warning ("could not read " + $file.FullName + ": " + $_.Exception.Message)
        }
    }
    Write-Host ("scanned " + $fileList.Count + " files")

    # Text that only exists at runtime comes from the Cloudflare Worker API
    # (renovation logs and visitor comments). It is not in the repository, so it
    # has to be fetched explicitly; otherwise the subset misses those glyphs and
    # the browser falls back to another font for them.
    function Add-ApiStrings($item, $list) {
        if ($item -is [string]) { $list.Add($item); return }
        if ($item -is [System.Collections.IEnumerable]) {
            foreach ($child in $item) { Add-ApiStrings $child $list }
            return
        }
        if ($item -is [psobject] -and $item.PSObject -and $item.PSObject.Properties) {
            foreach ($prop in $item.PSObject.Properties) { Add-ApiStrings $prop.Value $list }
        }
    }

    $apiOk = $true
    foreach ($endpoint in @('renovation-logs', 'comments')) {
        try {
            $response = Invoke-RestMethod -Uri ($apiBase + '/' + $endpoint) -TimeoutSec 25
            Add-ApiStrings $response $chunks
        }
        catch {
            $apiOk = $false
            Write-Warning ("could not fetch " + $endpoint + ": " + $_.Exception.Message)
        }
    }
    Write-Host ("collected " + $chunks.Count + " text chunks")

    # ---- dictionary --------------------------------------------------------

    function Read-DictParts {
        $dict = @{}
        foreach ($file in (Get-ChildItem (Join-Path $root 'opencc-lite-*.dat') | Sort-Object Name)) {
            foreach ($line in [System.IO.File]::ReadAllLines($file.FullName, [System.Text.Encoding]::UTF8)) {
                if (-not $line -or $line.StartsWith('#')) { continue }
                $tab = Find-Code $line $tabCode
                if ($tab -lt 1) { continue }
                $name = $line.Substring(0, $tab)
                $data = $line.Substring($tab + 1)
                if ($dict.ContainsKey($name)) { $dict[$name] = $dict[$name] + $data }
                else { $dict[$name] = $data }
            }
        }
        return $dict
    }

    $dict = Read-DictParts
    if (-not $dict.ContainsKey('STCharacters')) { throw 'dictionary files not found (opencc-lite-*.dat)' }
    Write-Host ("dictionary loaded: " + (($dict.Keys | Sort-Object) -join ', '))

    # ---- single character expansion (STCharacters) ----
    $charMap = @{}
    foreach ($entry in $dict['STCharacters'].Split('|')) {
        if (-not $entry) { continue }
        $sp = $entry.IndexOf(' ')
        if ($sp -lt 1) { continue }
        $charMap[$entry.Substring(0, $sp)] = $entry.Substring($sp + 1)
    }

    function Get-CharLevel([string]$text) {
        $sb = New-Object System.Text.StringBuilder
        foreach ($ch in $text.ToCharArray()) {
            $s = [string]$ch
            if ($charMap.ContainsKey($s)) { [void]$sb.Append($charMap[$s]) } else { [void]$sb.Append($s) }
        }
        return $sb.ToString()
    }

    function Get-DecodedValue([string]$key, [string]$payload) {
        if ($payload.StartsWith('=')) { return $payload.Substring(1) }
        $base = Get-CharLevel $key
        $out = New-Object System.Text.StringBuilder
        $cur = 0
        foreach ($op in (Split-ByCode $payload $osepCode)) {
            if (-not $op) { continue }
            $ci = Find-Code $op 0x003A
            if ($ci -lt 1) { throw ('malformed dictionary operation: ' + $op) }
            $pos = [int]$op.Substring(0, $ci)
            [void]$out.Append($base.Substring($cur, $pos - $cur))
            [void]$out.Append($op.Substring($ci + 1))
            $cur = $pos + 1
        }
        [void]$out.Append($base.Substring($cur))
        return $out.ToString()
    }

    # ---- trie for the Simplified -> Traditional direction ----
    $trie = @{}
    function Add-Word([string]$key, [string]$value) {
        $node = $trie
        foreach ($ch in $key.ToCharArray()) {
            $s = [string]$ch
            if (-not $node.ContainsKey($s)) { $node[$s] = @{} }
            $node = $node[$s]
        }
        $node[$marker] = $value
    }
    foreach ($entry in $dict['STCharacters'].Split('|')) {
        if (-not $entry) { continue }
        $sp = $entry.IndexOf(' ')
        if ($sp -lt 1) { continue }
        Add-Word $entry.Substring(0, $sp) $entry.Substring($sp + 1)
    }
    $phraseCount = 0
    foreach ($entry in $dict['STPhrases'].Split('|')) {
        if (-not $entry) { continue }
        $u = Find-Code $entry $sepCode
        if ($u -lt 0) {
            $sp = $entry.IndexOf(' ')
            if ($sp -gt 0) { Add-Word $entry.Substring(0, $sp) $entry.Substring($sp + 1) }
            else { Add-Word $entry (Get-CharLevel $entry) }
        }
        else {
            $key = $entry.Substring(0, $u)
            Add-Word $key (Get-DecodedValue $key $entry.Substring($u + 1))
        }
        $phraseCount++
    }

    # ---- Traditional variant pass (TWVariants), applied after the phrase pass ----
    $variantTrie = @{}
    function Add-Variant([string]$key, [string]$value) {
        $node = $variantTrie
        foreach ($ch in $key.ToCharArray()) {
            $s = [string]$ch
            if (-not $node.ContainsKey($s)) { $node[$s] = @{} }
            $node = $node[$s]
        }
        $node[$marker] = $value
    }
    if ($dict.ContainsKey('TWVariants')) {
        foreach ($entry in $dict['TWVariants'].Split('|')) {
            if (-not $entry) { continue }
            $sp = $entry.IndexOf(' ')
            if ($sp -lt 1) { continue }
            Add-Variant $entry.Substring(0, $sp) $entry.Substring($sp + 1)
        }
    }

    function Convert-Trie([string]$text, $rootTrie, [int]$maxLen) {
        $sb = New-Object System.Text.StringBuilder
        $i = 0
        $n = $text.Length
        while ($i -lt $n) {
            $node = $rootTrie
            $best = 0
            $bestVal = $null
            $lim = [Math]::Min($maxLen, $n - $i)
            for ($L = 1; $L -le $lim; $L++) {
                $c = [string]$text[$i + $L - 1]
                if (-not $node.ContainsKey($c)) { break }
                $node = $node[$c]
                if ($node.ContainsKey($marker)) { $best = $L; $bestVal = $node[$marker] }
            }
            if ($best -gt 0) { [void]$sb.Append($bestVal); $i += $best }
            else { [void]$sb.Append($text[$i]); $i++ }
        }
        return $sb.ToString()
    }

    $maxLen = 1
    foreach ($entry in $dict['STPhrases'].Split('|')) {
        if (-not $entry) { continue }
        $u = Find-Code $entry $sepCode
        $keyLen = if ($u -lt 0) { $entry.IndexOf(' ') } else { $u }
        if ($keyLen -gt $maxLen) { $maxLen = $keyLen }
    }
    $maxVariant = 1
    foreach ($entry in $dict['TWVariants'].Split('|')) {
        if (-not $entry) { continue }
        $sp = $entry.IndexOf(' ')
        if ($sp -lt 1) { continue }
        if ($sp -gt $maxVariant) { $maxVariant = $sp }
    }
    Write-Host ("trie ready: " + $phraseCount + " phrases, longest " + $maxLen)

    # ---- convert and collect ----
    $text = ($chunks -join "`n")
    Write-Host ("collected " + $text.Length + " characters")

    $traditional = Convert-Trie (Convert-Trie $text $trie $maxLen) $variantTrie $maxVariant
    Write-Host ("converted " + $traditional.Length + " characters")

    $chars = New-Object 'System.Collections.Generic.HashSet[string]'
    function Add-Chars([string]$source) {
        foreach ($ch in $source.ToCharArray()) {
            # Control characters cannot be rendered and would break the file
            # layout. U+FFFD is a replacement character left behind by broken
            # source data. Surrogates are dropped as well: a lone surrogate
            # cannot be encoded (it turns into U+FFFD on disk) and emoji have
            # no glyph in a CJK font anyway, the browser draws them with its
            # own emoji font.
            $code = [int]$ch
            if ($code -lt 0x20 -or $code -eq 0x7F -or $code -eq 0xFFFD) { continue }
            if ($code -ge 0xD800 -and $code -le 0xDFFF) { continue }
            [void]$chars.Add([string]$ch)
        }
    }
    Add-Chars $text
    Add-Chars $traditional
    for ($i = 0x20; $i -le 0x7E; $i++) { [void]$chars.Add([string][char]$i) }

    # CJK punctuation and full width signs the site may show.
    foreach ($cp in @(0x3000, 0x2013, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D, 0x2026,
                     0x3001, 0x3008, 0x3009, 0x300A, 0x300B, 0x300C, 0x300D, 0x300E,
                     0x300F, 0x3010, 0x3011, 0x3014, 0x3015, 0xFF01, 0xFF02, 0xFF03,
                     0xFF05, 0xFF08, 0xFF09, 0xFF0C, 0xFF0D, 0xFF0E, 0xFF1A, 0xFF1B,
                     0xFF1D, 0xFF1F, 0xFF0B, 0xFFE5, 0x00B7, 0x00D7, 0x00F7, 0x00A0)) {
        [void]$chars.Add([string][char]$cp)
    }

    # Never lose coverage: keep the characters of the previous run as well.
    Add-Chars $previous

    $ordered = New-Object System.Collections.Generic.List[string]
    foreach ($c in $chars) { $ordered.Add($c) }
    $arr = [string[]]$ordered.ToArray()
    [Array]::Sort($arr, [System.StringComparer]::Ordinal)

    Write-Charset $keep ($arr -join '')
    Write-Host ("wrote fonts/site-charset.txt with " + $chars.Count + " characters" +
                $(if ($apiOk) { '' } else { ' (API data was unreachable, kept the previous coverage)' }))
}
catch {
    $reason = $_.Exception.Message
    $where = ''
    try { $where = ($_.ScriptStackTrace -split "`n")[0] } catch { $where = '' }
    $flat = (($reason + ' | ' + $where) -replace '[\r\n\t]+', ' ')
    if ($flat.Length -gt 300) { $flat = $flat.Substring(0, 300) }
    Write-Host ("build-site-charset.ps1 failed: " + $flat)
    try {
        Write-Charset ($keep + @('# ERROR ' + $flat)) $previous
        Write-Host 'kept the previous charset and recorded the error in its header'
    }
    catch {
        Write-Host ('could not record the error: ' + $_.Exception.Message)
    }
    exit 0
}
