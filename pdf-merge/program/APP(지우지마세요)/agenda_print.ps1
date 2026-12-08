# 여러 문서 PDF 합본 도우미 - PDF 합치기 부품(C#, pdfium.dll 사용)
$PdfToolSource = @'
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.IO.Compression;
using System.Text;
using System.Text.RegularExpressions;

public static class PdfTool
{
    const string DLL = "pdfium";

    [StructLayout(LayoutKind.Sequential)]
    struct FileWrite
    {
        public int version;
        public IntPtr writeBlock;
    }

    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    delegate int WriteBlockFn(IntPtr pThis, IntPtr data, uint size);

    [DllImport(DLL)] static extern void FPDF_InitLibrary();
    [DllImport(DLL)] static extern IntPtr FPDF_CreateNewDocument();
    [DllImport(DLL)] static extern IntPtr FPDF_LoadMemDocument(IntPtr data, int size, IntPtr password);
    [DllImport(DLL)] static extern int FPDF_GetPageCount(IntPtr doc);
    [DllImport(DLL)] static extern int FPDF_ImportPages(IntPtr dest, IntPtr src, IntPtr pagerange, int index);
    [DllImport(DLL)] static extern int FPDF_GetPageSizeByIndex(IntPtr doc, int index, out double width, out double height);
    [DllImport(DLL)] static extern IntPtr FPDFPage_New(IntPtr doc, int index, double width, double height);
    [DllImport(DLL)] static extern void FPDF_ClosePage(IntPtr page);
    [DllImport(DLL)] static extern int FPDF_SaveAsCopy(IntPtr doc, ref FileWrite fw, uint flags);
    [DllImport(DLL)] static extern void FPDF_CloseDocument(IntPtr doc);
    [DllImport(DLL)] static extern uint FPDF_GetLastError();
    [DllImport(DLL)] static extern IntPtr FPDF_LoadPage(IntPtr doc, int index);
    [DllImport(DLL)] static extern float FPDF_GetPageWidthF(IntPtr page);
    [DllImport(DLL)] static extern IntPtr FPDFText_LoadPage(IntPtr page);
    [DllImport(DLL)] static extern int FPDFText_CountChars(IntPtr textPage);
    [DllImport(DLL)] static extern uint FPDFText_GetUnicode(IntPtr textPage, int index);
    [DllImport(DLL)] static extern int FPDFText_GetCharBox(IntPtr textPage, int index, out double left, out double right, out double bottom, out double top);
    [DllImport(DLL)] static extern void FPDFText_ClosePage(IntPtr textPage);
    [DllImport(DLL)] static extern int FPDFPage_TransFormWithClip(IntPtr page, ref FsMatrix matrix, IntPtr clipRect);

    [StructLayout(LayoutKind.Sequential)]
    struct FsMatrix { public float a, b, c, d, e, f; }

    [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr LoadLibraryW(string path);

    static bool ready = false;

    public static void Init(string dllPath)
    {
        if (ready) return;
        if (!string.IsNullOrEmpty(dllPath))
        {
            if (LoadLibraryW(dllPath) == IntPtr.Zero)
                throw new Exception("pdfium.dll 을 불러오지 못했습니다 (오류 " + Marshal.GetLastWin32Error() + ")");
        }
        FPDF_InitLibrary();
        ready = true;
    }

    class Opened
    {
        public IntPtr Doc;
        public IntPtr Buf;
    }

    static Opened Open(string path)
    {
        byte[] bytes = File.ReadAllBytes(path);
        IntPtr buf = Marshal.AllocHGlobal(bytes.Length);
        Marshal.Copy(bytes, 0, buf, bytes.Length);
        IntPtr doc = FPDF_LoadMemDocument(buf, bytes.Length, IntPtr.Zero);
        if (doc == IntPtr.Zero)
        {
            uint err = FPDF_GetLastError();
            Marshal.FreeHGlobal(buf);
            string why = err == 4 ? "암호가 걸린 PDF입니다" : (err == 3 ? "PDF 형식이 손상되었습니다" : "PDF를 열지 못했습니다 (오류 " + err + ")");
            throw new Exception(why);
        }
        Opened o = new Opened();
        o.Doc = doc;
        o.Buf = buf;
        return o;
    }

    static void Close(Opened o)
    {
        FPDF_CloseDocument(o.Doc);
        Marshal.FreeHGlobal(o.Buf);
    }

    public static int PageCount(string path)
    {
        Opened o = Open(path);
        try { return FPDF_GetPageCount(o.Doc); }
        finally { Close(o); }
    }

    // parts: PDF 파일 경로 또는 "*BLANK*" (바로 앞 쪽과 같은 크기의 빈 쪽)
    public static int Merge(string[] parts, string outPath)
    {
        IntPtr dest = FPDF_CreateNewDocument();
        try
        {
            foreach (string p in parts)
            {
                int n = FPDF_GetPageCount(dest);
                if (p == "*BLANK*")
                {
                    double w = 595.0, h = 842.0;
                    if (n > 0) FPDF_GetPageSizeByIndex(dest, n - 1, out w, out h);
                    IntPtr page = FPDFPage_New(dest, n, w, h);
                    if (page != IntPtr.Zero) FPDF_ClosePage(page);
                    continue;
                }
                Opened o = Open(p);
                try
                {
                    if (FPDF_ImportPages(dest, o.Doc, IntPtr.Zero, n) == 0)
                        throw new Exception("쪽을 합치지 못했습니다: " + Path.GetFileName(p));
                }
                finally { Close(o); }
            }
            int total = FPDF_GetPageCount(dest);
            using (FileStream fs = new FileStream(outPath, FileMode.Create, FileAccess.Write))
            {
                WriteBlockFn fn = delegate (IntPtr pThis, IntPtr data, uint size)
                {
                    byte[] chunk = new byte[size];
                    Marshal.Copy(data, chunk, 0, (int)size);
                    fs.Write(chunk, 0, (int)size);
                    return 1;
                };
                FileWrite fw = new FileWrite();
                fw.version = 1;
                fw.writeBlock = Marshal.GetFunctionPointerForDelegate(fn);
                int ok = FPDF_SaveAsCopy(dest, ref fw, 0);
                GC.KeepAlive(fn);
                if (ok == 0) throw new Exception("합본 PDF를 저장하지 못했습니다");
            }
            return total;
        }
        finally { FPDF_CloseDocument(dest); }
    }

    // ── 한글(hwpx) 인쇄 방식 설정 ──
    // settings.xml 의 PrintMethod (0 = 기본 인쇄, 4 = 2쪽 모아 찍기 등)
    static readonly Regex PrintMethodRe = new Regex("(name=\"PrintMethod\"[^>]*>)\\s*(\\d+)\\s*(<)");

    public static int GetHwpxPrintMethod(string path)
    {
        using (FileStream fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
        using (ZipArchive zip = new ZipArchive(fs, ZipArchiveMode.Read))
        {
            ZipArchiveEntry e = zip.GetEntry("settings.xml");
            if (e == null) return 0;
            string xml;
            using (StreamReader sr = new StreamReader(e.Open(), Encoding.UTF8)) xml = sr.ReadToEnd();
            Match m = PrintMethodRe.Match(xml);
            return m.Success ? int.Parse(m.Groups[2].Value) : 0;
        }
    }

    // 모아 찍기 등으로 되어 있으면 기본 인쇄(0)로 바꿉니다. 바꾸기 전 값을 돌려줍니다.
    public static int SetHwpxPrintMethodDefault(string path)
    {
        using (FileStream fs = new FileStream(path, FileMode.Open, FileAccess.ReadWrite))
        using (ZipArchive zip = new ZipArchive(fs, ZipArchiveMode.Update))
        {
            ZipArchiveEntry e = zip.GetEntry("settings.xml");
            if (e == null) return 0;
            string xml;
            using (StreamReader sr = new StreamReader(e.Open(), Encoding.UTF8)) xml = sr.ReadToEnd();
            Match m = PrintMethodRe.Match(xml);
            if (!m.Success) return 0;
            int old = int.Parse(m.Groups[2].Value);
            if (old == 0) return 0;
            string nx = xml.Substring(0, m.Index) + m.Groups[1].Value + "0" + m.Groups[3].Value + xml.Substring(m.Index + m.Length);
            byte[] b = new UTF8Encoding(false).GetBytes(nx);
            using (Stream s = e.Open()) { s.SetLength(0); s.Write(b, 0, b.Length); }
            return old;
        }
    }

    // ── 한글 PDF 위치 보정 ──
    // 첫 쪽 글자들의 가로 가운데 위치를 돌려줍니다: {쪽 너비, 글자 가운데 x}
    public static double[] MeasureTextCenter(string path)
    {
        Opened o = Open(path);
        try
        {
            IntPtr page = FPDF_LoadPage(o.Doc, 0);
            if (page == IntPtr.Zero) throw new Exception("쪽을 읽지 못했습니다");
            try
            {
                double w = FPDF_GetPageWidthF(page);
                IntPtr tp = FPDFText_LoadPage(page);
                double minL = double.MaxValue, maxR = double.MinValue;
                try
                {
                    int n = FPDFText_CountChars(tp);
                    for (int i = 0; i < n; i++)
                    {
                        uint ch = FPDFText_GetUnicode(tp, i);
                        if (ch <= 32) continue;
                        double l, r, b, t;
                        if (FPDFText_GetCharBox(tp, i, out l, out r, out b, out t) == 0) continue;
                        if (r <= l) continue;
                        if (l < minL) minL = l;
                        if (r > maxR) maxR = r;
                    }
                }
                finally { FPDFText_ClosePage(tp); }
                if (minL == double.MaxValue) throw new Exception("글자를 찾지 못했습니다");
                return new double[] { w, (minL + maxR) / 2.0 };
            }
            finally { FPDF_ClosePage(page); }
        }
        finally { Close(o); }
    }

    // hwpx 첫 구역의 왼쪽(제본 포함)·오른쪽 여백(pt)
    public static double[] GetHwpxMargins(string path)
    {
        using (FileStream fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
        using (ZipArchive zip = new ZipArchive(fs, ZipArchiveMode.Read))
        {
            ZipArchiveEntry e = zip.GetEntry("Contents/section0.xml");
            if (e == null) throw new Exception("구역 정보를 찾지 못했습니다");
            string xml;
            using (StreamReader sr = new StreamReader(e.Open(), Encoding.UTF8)) xml = sr.ReadToEnd();
            Match pp = Regex.Match(xml, "<hp:pagePr\\b[^>]*>");
            Match mg = Regex.Match(xml, "<hp:margin\\b[^>]*>");
            if (!mg.Success) throw new Exception("여백 정보를 찾지 못했습니다");
            double left = Attr(mg.Value, "left"), right = Attr(mg.Value, "right"), gutter = Attr(mg.Value, "gutter");
            string gt = pp.Success ? Regex.Match(pp.Value, "gutterType=\"([A-Z_]*)\"").Groups[1].Value : "LEFT_ONLY";
            if (gt == "LEFT_RIGHT") { left += gutter; right += gutter; }
            else if (gt != "TOP_BOTTOM") left += gutter;
            return new double[] { left / 100.0, right / 100.0 };
        }
    }

    static double Attr(string tag, string name)
    {
        Match m = Regex.Match(tag, "\\b" + name + "=\"(-?\\d+)\"");
        return m.Success ? double.Parse(m.Groups[1].Value) : 0;
    }

    // 모든 쪽의 내용을 (dx, dy)pt 만큼 옮겨 새 파일로 저장합니다. (dx +: 오른쪽, dy -: 아래쪽)
    public static void ShiftPages(string inPath, string outPath, double dx, double dy)
    {
        Opened o = Open(inPath);
        try
        {
            int n = FPDF_GetPageCount(o.Doc);
            for (int i = 0; i < n; i++)
            {
                IntPtr page = FPDF_LoadPage(o.Doc, i);
                if (page == IntPtr.Zero) continue;
                FsMatrix m = new FsMatrix();
                m.a = 1; m.d = 1; m.e = (float)dx; m.f = (float)dy;
                FPDFPage_TransFormWithClip(page, ref m, IntPtr.Zero);
                FPDF_ClosePage(page);
            }
            SaveDoc(o.Doc, outPath);
        }
        finally { Close(o); }
    }

    static void SaveDoc(IntPtr doc, string outPath)
    {
        using (FileStream fs = new FileStream(outPath, FileMode.Create, FileAccess.Write))
        {
            WriteBlockFn fn = delegate (IntPtr pThis, IntPtr data, uint size)
            {
                byte[] chunk = new byte[size];
                Marshal.Copy(data, chunk, 0, (int)size);
                fs.Write(chunk, 0, (int)size);
                return 1;
            };
            FileWrite fw = new FileWrite();
            fw.version = 1;
            fw.writeBlock = Marshal.GetFunctionPointerForDelegate(fn);
            int ok = FPDF_SaveAsCopy(doc, ref fw, 0);
            GC.KeepAlive(fn);
            if (ok == 0) throw new Exception("PDF를 저장하지 못했습니다");
        }
    }
}

'@

# ─────────────────────────────────────────────
# 여러 문서 PDF 합본 도우미 (PowerShell 버전)
# ─────────────────────────────────────────────
$ErrorActionPreference = 'Stop'
$AppDir  = Split-Path -Parent $MyInvocation.MyCommand.Path
$RootDir = Split-Path -Parent $AppDir
$AppName = '여러 문서 PDF 합본 도우미'
$ConfigPath = Join-Path $AppDir 'settings.json'
$MergedName = '인쇄용합본.pdf'

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

function Write-ErrorLog([string]$text) {
    try { Set-Content -LiteralPath (Join-Path $RootDir '오류기록.txt') -Value $text -Encoding UTF8 } catch {}
}

trap {
    Write-ErrorLog ($_ | Out-String)
    [System.Windows.Forms.MessageBox]::Show("프로그램 실행 중 문제가 생겼습니다.`n`n$($_.Exception.Message)`n`n프로그램 폴더의 '오류기록.txt'를 보내 주세요.", $AppName) | Out-Null
    exit
}

try {
    Add-Type -AssemblyName System.IO.Compression
    $zipRef = [System.IO.Compression.ZipArchive].Assembly.Location
    Add-Type -TypeDefinition $PdfToolSource -Language CSharp -ReferencedAssemblies $zipRef
    [PdfTool]::Init((Join-Path $AppDir 'pdfium.dll'))
} catch {
    Write-ErrorLog ($_ | Out-String)
    [System.Windows.Forms.MessageBox]::Show("PDF 합치기 부품을 불러오지 못했습니다.`n`n$($_.Exception.Message)`n`n'오류기록.txt'를 보내 주세요.", $AppName) | Out-Null
    exit
}

$GuideText = @'
■ 이 프로그램이 하는 일
   폴더 안의 한글·엑셀·PDF 파일을 번호 순서대로 PDF로 바꿔 하나의 '합본 PDF'로 만듭니다.
   합본을 열어 인쇄 창에서 매수만 정하면 한 부(세트)씩 출력됩니다.

■ 인식할 수 있는 파일
   한글(.hwp .hwpx) · 엑셀(.xlsx .xls .xlsm) · PDF(.pdf)
   ※ 오즈(.ozd)는 인식하지 못합니다. 세입세출예산명세서 등 오즈 파일은
      오즈 뷰어에서 PDF로 내려받아주세요.

■ PDF 합본 파일의 파일 순서 인식 규칙 (업로드할 파일명은 아래와 같은 규칙으로 파일 이름 붙이기)
   ① 이름 맨 앞에 숫자를 씁니다. 1, 2, 3 같은 순번도 되고 412, 413 같은 안건번호도 됩니다.
       예) 1. 개최계획.hwp    2. 개최공고.hwp    3. 사전의견서.pdf
   ② 숫자 크기 순서로 정렬됩니다. 9 다음에 10이 옵니다. (01, 02처럼 써도 됩니다)
   ③ 숫자 뒤에는 마침표·띄어쓰기·밑줄 무엇이든 됩니다.  '1.'  '1 '  '1_'  '01.' 모두 1번
   ④ 붙임은 본 번호 뒤에 하이픈(-)을 붙입니다.
       예) 3. 안건발의서.hwp → 3-붙임1. 계획서.hwp → 3-붙임2. 명단.xlsx   ('3-1', '3-2'도 됩니다)
       '380. 붙임 예산서.pdf'처럼 번호 뒤에 '붙임'이라고만 써도 본문 다음에 옵니다.
       같은 번호 안에서는 본문이 먼저, 그다음 붙임1, 붙임2 … 순서입니다.
   ⑤ 이름 맨 앞의 '제62회' 같은 회차는 건너뛰고 그 뒤 숫자를 읽습니다.  예) 제62회 2.개최공고 → 2번
   ⑥ 번호가 없는 파일은 합본에서 빠지고 목록에 빨간 글씨로 표시됩니다.
   ※ 주의: 붙임을 점으로 나누면 안 됩니다. '1.2 계획'은 그냥 1번으로 읽힙니다.
   ※ 주의: '2026학년도 계획'처럼 연도로 시작하면 2026번으로 읽힙니다. 앞에 순번을 붙여 주세요.

■ 순서 바꾸기
   불러온 순서가 틀리면 목록에서 파일을 클릭한 뒤 오른쪽 ▲ 위로 / ▼ 아래로 버튼으로 옮깁니다.
   (키보드 Alt+↑ / Alt+↓ 도 됩니다.) 바꾼 순서는 폴더별로 기억되어 다음에 열어도 유지됩니다.
   폴더에 파일을 넣거나 빼면 번호 순서로 다시 정렬되고, '번호 순서로 되돌리기'로 언제든 처음 순서로 돌아갑니다.

■ 합본 저장
   합본은 고른 폴더 안에 '인쇄용합본.pdf'로 저장되고, 다시 만들면 덮어씁니다.
   (이 파일은 다음 합본 때 자동으로 빠집니다.) 프로그램을 다시 열면 지난번 폴더를 자동으로 불러옵니다.
   다른 폴더로 새로 시작하려면 '새로 시작' 버튼을 누르세요. 화면만 비우고 폴더 안의 파일은 그대로 둡니다.

■ 한글
   파일이 '모아 찍기(2쪽씩)'로 되어 있어도 한 쪽씩(기본 인쇄 형태) PDF로 바꿉니다.
   한글이 PDF로 저장할 때 내용이 왼쪽 위로 몇 mm 밀리는 현상을 자동으로 바로잡아 가운데에 맞춥니다.
   가로로 된 쪽은 가로 그대로 한 쪽으로 들어가며, 다음 쪽으로 밀리지 않습니다.
   가로로 된 쪽은 인쇄할 때 프린터가 자동으로 돌려서 A4에 맞게 찍어 줍니다.

■ 엑셀
   A4 한 장에 들어가도록 자동 축소하고, 세로·가로 중 글씨가 더 크게 나오는 방향을 고릅니다.
   인쇄 영역을 지정해 둔 파일은 그 부분만 출력합니다. 원본 파일은 바뀌지 않습니다.

■ 양면 인쇄용 빈 페이지
   홀수 쪽으로 끝나는 파일 뒤에 빈 쪽을 넣어, 다음 파일이 새 종이 앞면에서 시작하게 합니다.

■ 인쇄 방법
   합본이 열리면 Ctrl+P → 매수(예: 14) → 한 부씩 인쇄 → 양면(긴 쪽 넘기기) → 흑백 → 인쇄
'@

# ─────────────────────────────────────────────
# 파일 목록 (번호 순서)
# ─────────────────────────────────────────────
function Get-Kind([string]$ext) {
    switch ($ext.ToLower()) {
        { $_ -in '.hwp', '.hwpx' }          { return '한글' }
        { $_ -in '.xlsx', '.xls', '.xlsm' } { return '엑셀' }
        '.pdf'                               { return 'PDF' }
        { $_ -in '.ozd', '.ozr' }           { return '오즈' }
        default                              { return $null }
    }
}

function Get-AgendaFiles([string]$folder) {
    $targets = New-Object System.Collections.ArrayList
    $excluded = New-Object System.Collections.ArrayList
    foreach ($f in Get-ChildItem -LiteralPath $folder -File) {
        if ($f.Name.StartsWith('~$') -or $f.Name.StartsWith('.~')) { continue }
        if ($f.Name -eq $MergedName) {
            [void]$excluded.Add([pscustomobject]@{ Name = $f.Name; Kind = 'PDF'; Reason = '이 프로그램이 만든 합본 (자동 제외)'; Warn = $false })
            continue
        }
        $kind = Get-Kind $f.Extension
        if (-not $kind) {
            [void]$excluded.Add([pscustomobject]@{ Name = $f.Name; Kind = $f.Extension; Reason = '지원하지 않는 형식'; Warn = $false })
            continue
        }
        if ($kind -eq '오즈') {
            [void]$excluded.Add([pscustomobject]@{ Name = $f.Name; Kind = $kind; Reason = 'PDF로 내려받아 넣어 주세요'; Warn = $true })
            continue
        }
        $stem = [IO.Path]::GetFileNameWithoutExtension($f.Name)
        $stem = $stem -replace '^\s*제\s*\d+\s*회\s*', ''
        $m = [regex]::Match($stem, '^\s*(\d+)')
        if (-not $m.Success) {
            [void]$excluded.Add([pscustomobject]@{ Name = $f.Name; Kind = $kind; Reason = '번호 없음'; Warn = $true })
            continue
        }
        # 붙임 순서: '3-붙임2', '3-2', '3. 붙임 …'(번호 없으면 붙임1로 봄)
        $rest = $stem.Substring($m.Length)
        $sub = 0
        $m2 = [regex]::Match($rest, '^\s*[-_.]?\s*붙임\s?(\d{1,2}(?!\d))?')
        if ($m2.Success) {
            if ($m2.Groups[1].Success) { $sub = [int64]$m2.Groups[1].Value } else { $sub = 1 }
        } else {
            $m3 = [regex]::Match($rest, '^\s*[-_]\s*(\d+)')
            if ($m3.Success) { $sub = [int64]$m3.Groups[1].Value }
        }
        [void]$targets.Add([pscustomobject]@{
            Name = $f.Name; Path = $f.FullName; Kind = $kind
            Main = [int64]$m.Groups[1].Value; Sub = $sub
        })
    }
    $sorted = @($targets | Sort-Object -Property @{ Expression = { $_.Main } }, @{ Expression = { $_.Sub } }, Name)
    return @{ Targets = $sorted; Excluded = @($excluded) }
}

# ─────────────────────────────────────────────
# 엑셀 → PDF  (A4 한 장 맞춤, 방향 자동)
# ─────────────────────────────────────────────
function Set-ExcelFit($xl, $ws) {
    try {
        $empty = ($xl.WorksheetFunction.CountA($ws.UsedRange) -eq 0)
        if ($empty -and $ws.Shapes.Count -eq 0) { return $false }
    } catch { return $true }   # 차트 시트 등은 그대로 출력
    $ps = $ws.PageSetup
    $area = $ps.PrintArea
    if ($area) { $rng = $ws.Range($area) } else { $rng = $ws.UsedRange }
    $w = [double]$rng.Width; $h = [double]$rng.Height
    if ($w -le 0 -or $h -le 0) { $w = 1; $h = 1 }
    $portrait  = [Math]::Min(595 / $w, 842 / $h)
    $landscape = [Math]::Min(842 / $w, 595 / $h)
    try { $xl.PrintCommunication = $false } catch {}
    try { $ps.PaperSize = 9 } catch {}
    if ($landscape -gt $portrait) { $ps.Orientation = 2 } else { $ps.Orientation = 1 }
    $ps.Zoom = $false
    $ps.FitToPagesWide = 1
    $ps.FitToPagesTall = 1
    try { $ps.CenterHorizontally = $true } catch {}
    try { $xl.PrintCommunication = $true } catch {}
    return $true
}

function Convert-Excel($xl, [string]$src, [string]$outBase, [bool]$allSheets) {
    $outs = New-Object System.Collections.ArrayList
    $wb = $xl.Workbooks.Open($src, 0, $true)
    try {
        if ($allSheets) { $sheets = @($wb.Worksheets | Where-Object { $_.Visible -eq -1 }) }
        else { $sheets = @($wb.ActiveSheet) }
        $i = 0
        foreach ($ws in $sheets) {
            $i++
            if (-not (Set-ExcelFit $xl $ws)) { continue }
            $out = "{0}_{1}.pdf" -f $outBase, $i
            $ws.ExportAsFixedFormat(0, $out)
            if (Test-Path -LiteralPath $out) { [void]$outs.Add($out) }
        }
    } finally {
        $wb.Close($false)
        [void][Runtime.InteropServices.Marshal]::ReleaseComObject($wb)
    }
    if ($outs.Count -eq 0) { throw '출력할 내용이 있는 시트를 찾지 못했습니다' }
    return $outs.ToArray()
}

# ─────────────────────────────────────────────
# 한글 → PDF
# ─────────────────────────────────────────────
function Register-HwpSecurityModule {
    $dll = Get-ChildItem -LiteralPath $AppDir, $RootDir -Filter 'FilePathChecker*.dll' -File -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $dll) { return }
    try {
        $key = 'HKCU:\Software\HNC\HwpAutomation\Modules'
        if (-not (Test-Path $key)) { New-Item -Path $key -Force | Out-Null }
        New-ItemProperty -Path $key -Name 'FilePathCheckerModule' -Value $dll.FullName -PropertyType String -Force | Out-Null
    } catch {}
}

function Start-Hwp {
    Register-HwpSecurityModule
    $h = New-Object -ComObject 'HWPFrame.HwpObject'
    try { [void]$h.RegisterModule('FilePathCheckDLL', 'FilePathCheckerModule') } catch {}
    try { $h.XHwpWindows.Item(0).Visible = $false } catch {}
    try { [void]$h.SetMessageBoxMode(0x00010011) } catch {}
    return $h
}

function Open-HwpDoc($h, [string]$path) {
    $ok = $h.Open($path, '', 'forceopen:true;suspendpassword:true;versionwarning:false')
    if (-not $ok) { throw '한글에서 파일을 열지 못했습니다' }
}

function Save-HwpPdf($h, [string]$out) {
    try { [void]$h.SaveAs($out, 'PDF', '') } catch {}
    if (-not (Test-Path -LiteralPath $out)) {
        $set = $h.HParameterSet.HFileOpenSave
        [void]$h.HAction.GetDefault('FileSaveAsPdf', $set.HSet)
        $set.filename = $out
        $set.Format = 'PDF'
        [void]$h.HAction.Execute('FileSaveAsPdf', $set.HSet)
    }
}

# 한글이 PDF로 저장할 때 프린터 여백 보정값만큼 내용이 왼쪽·위로 밀리는 현상이 있어,
# 가운데 정렬한 시험 글자를 PDF로 저장해 실제로 밀리는 양을 잽니다. (PC·프린터마다 다름)
$script:HwpShift = 0.0
function Measure-HwpShift($h, [string]$tmp) {
    try {
        $calHwpx = Join-Path $tmp 'calib.hwpx'
        $calPdf  = Join-Path $tmp 'calib.pdf'
        try { [void]$h.Clear(1) } catch {}
        [void]$h.HAction.Run('ParagraphShapeAlignCenter')
        $p = $h.HParameterSet.HInsertText
        [void]$h.HAction.GetDefault('InsertText', $p.HSet)
        $p.Text = 'HHHHHHHHHHHHHHHHHHHH'
        [void]$h.HAction.Execute('InsertText', $p.HSet)
        [void]$h.SaveAs($calHwpx, 'HWPX', '')
        Save-HwpPdf $h $calPdf
        try { [void]$h.Clear(1) } catch {}
        $m = [PdfTool]::GetHwpxMargins($calHwpx)
        $c = [PdfTool]::MeasureTextCenter($calPdf)
        $expected = ($m[0] + ($c[0] - $m[1])) / 2
        $dx = $expected - $c[1]
        if ([Math]::Abs($dx) -gt 40) { return 0.0 }
        return [double]$dx
    } catch {
        try { [void]$h.Clear(1) } catch {}
        return 0.0
    }
}

# 한글 → PDF
#  파일에 '모아 찍기' 같은 인쇄 방식이 저장되어 있으면 PDF도 그렇게 저장되므로,
#  복사본(hwpx)의 인쇄 방식을 '기본 인쇄'로 바꾼 뒤 PDF로 저장합니다. 원본은 그대로 둡니다.
function Convert-Hwp($h, [string]$src, [string]$outBase) {
    $out = "$outBase.pdf"
    $work = "$outBase.hwpx"
    $ext = [IO.Path]::GetExtension($src).ToLower()
    try {
        if ($ext -eq '.hwpx') {
            Copy-Item -LiteralPath $src -Destination $work -Force
            [void][PdfTool]::SetHwpxPrintMethodDefault($work)
            Open-HwpDoc $h $work
        } else {
            Open-HwpDoc $h $src
            # .hwp 는 설정을 직접 고칠 수 없어 임시 hwpx로 저장해서 확인합니다.
            $pm = 0
            try {
                [void]$h.SaveAs($work, 'HWPX', '')
                if (Test-Path -LiteralPath $work) { $pm = [PdfTool]::SetHwpxPrintMethodDefault($work) }
            } catch {}
            if ($pm -gt 0) {
                try { [void]$h.Clear(1) } catch {}
                Open-HwpDoc $h $work
            }
        }
        $docPages = 0
        try { $docPages = [int]$h.PageCount } catch {}
        Save-HwpPdf $h $out
    } finally {
        try { [void]$h.Clear(1) } catch {}
    }
    if (-not (Test-Path -LiteralPath $out)) { throw 'PDF로 저장하지 못했습니다' }
    if ($docPages -gt 0) {
        $pdfPages = [PdfTool]::PageCount($out)
        if ($pdfPages -lt $docPages) {
            throw "모아찍기 설정을 풀지 못했습니다 (문서 $docPages`쪽 → PDF $pdfPages`쪽)"
        }
    }
    # 밀린 만큼 되돌리기 (오른쪽으로 dx, 아래로 같은 양)
    if ([Math]::Abs($script:HwpShift) -ge 0.5) {
        $fixed = "$outBase.fixed.pdf"
        [PdfTool]::ShiftPages($out, $fixed, $script:HwpShift, -$script:HwpShift)
        $out = $fixed
    }
    return $out
}

# ─────────────────────────────────────────────
# 설정 저장
# ─────────────────────────────────────────────
$cfg = @{ folder = ''; pad = 'file'; allSheets = $false; orders = @{} }
if (Test-Path -LiteralPath $ConfigPath) {
    try {
        $j = Get-Content -LiteralPath $ConfigPath -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($j.folder) { $cfg.folder = $j.folder }
        if ($j.pad) { $cfg.pad = $j.pad }
        if ($j.allSheets) { $cfg.allSheets = [bool]$j.allSheets }
        if ($j.orders) { foreach ($pp in $j.orders.PSObject.Properties) { $cfg.orders[$pp.Name] = @($pp.Value) } }
    } catch {}
}
function Save-Config {
    try { ($cfg | ConvertTo-Json -Depth 5) | Set-Content -LiteralPath $ConfigPath -Encoding UTF8 } catch {}
}

# ─────────────────────────────────────────────
# 화면
# ─────────────────────────────────────────────
[System.Windows.Forms.Application]::EnableVisualStyles()
$font     = New-Object System.Drawing.Font('맑은 고딕', 9.5)
$fontBold = New-Object System.Drawing.Font('맑은 고딕', 10.5, [System.Drawing.FontStyle]::Bold)

$form = New-Object System.Windows.Forms.Form
$form.Text = $AppName
$form.Font = $font
$form.Size = New-Object System.Drawing.Size(980, 900)
$form.MinimumSize = New-Object System.Drawing.Size(760, 640)
$form.StartPosition = 'CenterScreen'

$layout = New-Object System.Windows.Forms.TableLayoutPanel
$layout.Dock = 'Fill'
$layout.Padding = New-Object System.Windows.Forms.Padding(10)
$layout.ColumnCount = 1
$layout.RowCount = 7
[void]$layout.RowStyles.Add((New-Object System.Windows.Forms.RowStyle('Absolute', 300)))
[void]$layout.RowStyles.Add((New-Object System.Windows.Forms.RowStyle('Absolute', 40)))
[void]$layout.RowStyles.Add((New-Object System.Windows.Forms.RowStyle('Absolute', 96)))
[void]$layout.RowStyles.Add((New-Object System.Windows.Forms.RowStyle('Percent', 100)))
[void]$layout.RowStyles.Add((New-Object System.Windows.Forms.RowStyle('Absolute', 26)))
[void]$layout.RowStyles.Add((New-Object System.Windows.Forms.RowStyle('Absolute', 28)))
[void]$layout.RowStyles.Add((New-Object System.Windows.Forms.RowStyle('Absolute', 50)))
$form.Controls.Add($layout)

# 설명
$guide = New-Object System.Windows.Forms.RichTextBox
$guide.ReadOnly = $true
$guide.ScrollBars = 'Vertical'
$guide.Dock = 'Fill'
$guide.Font = $font
$guide.BackColor = [System.Drawing.Color]::FromArgb(248, 247, 240)
$guide.TabStop = $false
$guide.DetectUrls = $false
$guide.Text = ($GuideText -replace "`r?`n", "`n")
# 강조 글씨 (빨간색 / 파란색)
$red  = [System.Drawing.Color]::Red
$blue = [System.Drawing.Color]::FromArgb(0, 70, 200)
$fontEm = New-Object System.Drawing.Font('맑은 고딕', 9.5, [System.Drawing.FontStyle]::Bold)
$marks = @(
    @("폴더 안의 한글·엑셀·PDF 파일을 번호 순서대로 PDF로 바꿔 하나의 '합본 PDF'로 만듭니다.", $red),
    @('한글(.hwp .hwpx) · 엑셀(.xlsx .xls .xlsm) · PDF(.pdf)', $red),
    @('※ 오즈(.ozd)는 인식하지 못합니다. 세입세출예산명세서 등 오즈 파일은', $blue),
    @('오즈 뷰어에서 PDF로 내려받아주세요.', $blue),
    @('이름 맨 앞에 숫자를 씁니다. 1, 2, 3 같은 순번도 되고 412, 413 같은 안건번호도 됩니다.', $blue),
    @('붙임은 본 번호 뒤에 하이픈(-)을 붙입니다.', $blue),
    @("파일이 '모아 찍기(2쪽씩)'로 되어 있어도 한 쪽씩(기본 인쇄 형태) PDF로 바꿉니다.", $blue),
    @('A4 한 장에 들어가도록 자동 축소하고, 세로·가로 중 글씨가 더 크게 나오는 방향을 고릅니다.', $blue),
    @('PDF 합본 파일의 파일 순서 인식 규칙 (업로드할 파일명은 아래와 같은 규칙으로 파일 이름 붙이기)', $red)
)
foreach ($mk in $marks) {
    $at = $guide.Text.IndexOf($mk[0])
    if ($at -ge 0) {
        $guide.Select($at, $mk[0].Length)
        $guide.SelectionColor = $mk[1]
        $guide.SelectionFont = $fontEm
    }
}
$guide.Select(0, 0)
$layout.Controls.Add($guide, 0, 0)

# 폴더
$folderPanel = New-Object System.Windows.Forms.TableLayoutPanel
$folderPanel.Dock = 'Fill'
$folderPanel.ColumnCount = 3
[void]$folderPanel.ColumnStyles.Add((New-Object System.Windows.Forms.ColumnStyle('Absolute', 80)))
[void]$folderPanel.ColumnStyles.Add((New-Object System.Windows.Forms.ColumnStyle('Percent', 100)))
[void]$folderPanel.ColumnStyles.Add((New-Object System.Windows.Forms.ColumnStyle('Absolute', 110)))
$lblFolder = New-Object System.Windows.Forms.Label
$lblFolder.Text = '파일 폴더'
$lblFolder.TextAlign = 'MiddleLeft'
$lblFolder.Dock = 'Fill'
$txtFolder = New-Object System.Windows.Forms.TextBox
$txtFolder.Dock = 'Fill'
$txtFolder.Margin = New-Object System.Windows.Forms.Padding(3, 8, 3, 3)
$txtFolder.Text = $cfg.folder
$btnFolder = New-Object System.Windows.Forms.Button
$btnFolder.Text = '폴더 선택'
$btnFolder.Dock = 'Fill'
$folderPanel.Controls.Add($lblFolder, 0, 0)
$folderPanel.Controls.Add($txtFolder, 1, 0)
$folderPanel.Controls.Add($btnFolder, 2, 0)
$layout.Controls.Add($folderPanel, 0, 1)

# 설정
$grp = New-Object System.Windows.Forms.GroupBox
$grp.Text = '설정'
$grp.Dock = 'Fill'
$lblPad = New-Object System.Windows.Forms.Label
$lblPad.Text = '양면 인쇄용 빈 페이지:'
$lblPad.AutoSize = $true
$lblPad.Location = New-Object System.Drawing.Point(12, 24)
$rbFile = New-Object System.Windows.Forms.RadioButton
$rbFile.Text = '파일마다 (각 파일이 새 종이에서 시작)'
$rbFile.AutoSize = $true
$rbFile.Location = New-Object System.Drawing.Point(170, 22)
$rbGroup = New-Object System.Windows.Forms.RadioButton
$rbGroup.Text = '번호마다 (본문+붙임을 한 묶음으로)'
$rbGroup.AutoSize = $true
$rbGroup.Location = New-Object System.Drawing.Point(470, 22)
$rbNone = New-Object System.Windows.Forms.RadioButton
$rbNone.Text = '넣지 않음 (단면 인쇄 시 활용)'
$rbNone.AutoSize = $true
$rbNone.Location = New-Object System.Drawing.Point(170, 46)
$rbFile.ForeColor = $blue
$rbFile.Font = $fontEm
switch ($cfg.pad) { 'group' { $rbGroup.Checked = $true } 'none' { $rbNone.Checked = $true } default { $rbFile.Checked = $true } }
$chkSheets = New-Object System.Windows.Forms.CheckBox
$chkSheets.Text = '엑셀은 모든 시트 출력 (끄면 파일을 열었을 때 보이는 시트만)'
$chkSheets.AutoSize = $true
$chkSheets.Location = New-Object System.Drawing.Point(12, 70)
$chkSheets.Checked = $cfg.allSheets
$chkSheets.ForeColor = $blue
$chkSheets.Font = $fontEm
$grp.Controls.AddRange(@($lblPad, $rbFile, $rbGroup, $rbNone, $chkSheets))
$layout.Controls.Add($grp, 0, 2)

# 목록
$list = New-Object System.Windows.Forms.ListView
$list.View = 'Details'
$list.FullRowSelect = $true
$list.GridLines = $true
$list.Dock = 'Fill'
[void]$list.Columns.Add('순서', 50, 'Center')
[void]$list.Columns.Add('파일 이름', 480)
[void]$list.Columns.Add('종류', 60, 'Center')
[void]$list.Columns.Add('쪽수', 90, 'Center')
[void]$list.Columns.Add('상태', 230)
$list.MultiSelect = $false
$list.HideSelection = $false

# 순서 바꾸기 버튼 (목록 오른쪽)
$listPanel = New-Object System.Windows.Forms.TableLayoutPanel
$listPanel.Dock = 'Fill'
$listPanel.ColumnCount = 2
$listPanel.Margin = New-Object System.Windows.Forms.Padding(0)
[void]$listPanel.ColumnStyles.Add((New-Object System.Windows.Forms.ColumnStyle('Percent', 100)))
[void]$listPanel.ColumnStyles.Add((New-Object System.Windows.Forms.ColumnStyle('Absolute', 120)))
$orderPanel = New-Object System.Windows.Forms.FlowLayoutPanel
$orderPanel.Dock = 'Fill'
$orderPanel.FlowDirection = 'TopDown'
$orderPanel.WrapContents = $false
$lblOrder = New-Object System.Windows.Forms.Label
$lblOrder.Text = "순서 바꾸기`n(파일을 고른 뒤)"
$lblOrder.AutoSize = $true
$lblOrder.Margin = New-Object System.Windows.Forms.Padding(4, 2, 0, 6)
$btnUp = New-Object System.Windows.Forms.Button
$btnUp.Text = '▲ 위로'
$btnUp.Size = New-Object System.Drawing.Size(108, 36)
$btnDown = New-Object System.Windows.Forms.Button
$btnDown.Text = '▼ 아래로'
$btnDown.Size = New-Object System.Drawing.Size(108, 36)
$btnTop = New-Object System.Windows.Forms.Button
$btnTop.Text = '맨 위로'
$btnTop.Size = New-Object System.Drawing.Size(108, 32)
$btnBottom = New-Object System.Windows.Forms.Button
$btnBottom.Text = '맨 아래로'
$btnBottom.Size = New-Object System.Drawing.Size(108, 32)
$btnResetOrder = New-Object System.Windows.Forms.Button
$btnResetOrder.Text = '번호 순서로 되돌리기'
$btnResetOrder.Size = New-Object System.Drawing.Size(108, 48)
$btnResetOrder.Margin = New-Object System.Windows.Forms.Padding(3, 18, 3, 3)
$orderPanel.Controls.AddRange(@($lblOrder, $btnUp, $btnDown, $btnTop, $btnBottom, $btnResetOrder))
$listPanel.Controls.Add($list, 0, 0)
$listPanel.Controls.Add($orderPanel, 1, 0)
$layout.Controls.Add($listPanel, 0, 3)

$progress = New-Object System.Windows.Forms.ProgressBar
$progress.Dock = 'Fill'
$layout.Controls.Add($progress, 0, 4)

$lblStatus = New-Object System.Windows.Forms.Label
$lblStatus.Dock = 'Fill'
$lblStatus.TextAlign = 'MiddleLeft'
$lblStatus.Text = '합칠 파일이 들어 있는 폴더를 고르세요.'
$layout.Controls.Add($lblStatus, 0, 5)

$btnPanel = New-Object System.Windows.Forms.FlowLayoutPanel
$btnPanel.Dock = 'Fill'
$btnPanel.FlowDirection = 'RightToLeft'
$btnMake = New-Object System.Windows.Forms.Button
$btnMake.Text = 'PDF 합본 만들기'
$btnMake.Font = $fontBold
$btnMake.Size = New-Object System.Drawing.Size(190, 40)
$btnOpen = New-Object System.Windows.Forms.Button
$btnOpen.Text = '합본 열기'
$btnOpen.Size = New-Object System.Drawing.Size(110, 40)
$btnOpen.Enabled = $false
$btnOpenDir = New-Object System.Windows.Forms.Button
$btnOpenDir.Text = '폴더 열기'
$btnOpenDir.Size = New-Object System.Drawing.Size(160, 40)
$btnOpenDir.Enabled = $false
$btnRefresh = New-Object System.Windows.Forms.Button
$btnRefresh.Text = '목록 새로고침'
$btnRefresh.Size = New-Object System.Drawing.Size(130, 40)
$btnNew = New-Object System.Windows.Forms.Button
$btnNew.Text = '새로 시작'
$btnNew.Size = New-Object System.Drawing.Size(110, 40)
$btnPanel.Controls.AddRange(@($btnMake, $btnOpen, $btnOpenDir, $btnRefresh, $btnNew))
$layout.Controls.Add($btnPanel, 0, 6)

$script:Targets = @()
$script:Excluded = @()
$script:LastPdf = $null

function Get-PadMode {
    if ($rbGroup.Checked) { return 'group' }
    if ($rbNone.Checked) { return 'none' }
    return 'file'
}

function Update-List {
    $folder = $txtFolder.Text.Trim()
    $list.Items.Clear()
    $script:LastPdf = $null; $btnOpen.Enabled = $false; $btnOpenDir.Enabled = $false
    if (-not $folder -or -not (Test-Path -LiteralPath $folder -PathType Container)) {
        $lblStatus.Text = '폴더를 찾을 수 없습니다. 다시 골라 주세요.'
        $script:Targets = @(); $script:Excluded = @()
        return
    }
    $r = Get-AgendaFiles $folder
    $script:Targets = $r.Targets
    $script:Excluded = $r.Excluded
    $script:OrderNote = ''
    $key = Get-FolderKey $folder
    if ($cfg.orders.ContainsKey($key)) {
        $ordered = Get-SavedOrder $script:Targets $cfg.orders[$key]
        if ($null -ne $ordered) {
            $script:Targets = $ordered
            $script:OrderNote = ' · 직접 바꾼 순서 적용 중'
        } else {
            $cfg.orders.Remove($key); Save-Config
            $script:OrderNote = ' · 폴더의 파일이 바뀌어 번호 순서로 다시 정렬했습니다'
        }
    }
    Show-TargetList
}

# 폴더별로 저장한 순서를 키로 찾기 위한 경로
function Get-FolderKey([string]$folder) {
    try { return (Resolve-Path -LiteralPath $folder).ProviderPath.TrimEnd('\').ToLower() } catch { return $folder.ToLower() }
}

# 저장된 순서(파일 이름 목록)와 지금 폴더의 파일이 똑같을 때만 그 순서대로 돌려줌
function Get-SavedOrder($targets, $names) {
    $names = @($names)
    if ($names.Count -ne $targets.Count) { return $null }
    $byName = @{}
    foreach ($t in $targets) { $byName[$t.Name] = $t }
    $out = New-Object System.Collections.ArrayList
    foreach ($n in $names) {
        if (-not $byName.ContainsKey($n)) { return $null }
        [void]$out.Add($byName[$n])
    }
    return , $out.ToArray()
}

# 목록 화면 다시 그리기
function Show-TargetList([int]$select = -1) {
    $list.BeginUpdate()
    $list.Items.Clear()
    $i = 0
    foreach ($t in $script:Targets) {
        $i++
        $item = New-Object System.Windows.Forms.ListViewItem([string]$i)
        [void]$item.SubItems.Add($t.Name)
        [void]$item.SubItems.Add($t.Kind)
        [void]$item.SubItems.Add('')
        [void]$item.SubItems.Add('대기')
        [void]$list.Items.Add($item)
    }
    foreach ($e in $script:Excluded) {
        $item = New-Object System.Windows.Forms.ListViewItem('-')
        [void]$item.SubItems.Add($e.Name)
        [void]$item.SubItems.Add($e.Kind)
        [void]$item.SubItems.Add('')
        [void]$item.SubItems.Add('빠짐: ' + $e.Reason)
        if ($e.Warn) { $item.ForeColor = [System.Drawing.Color]::Firebrick } else { $item.ForeColor = [System.Drawing.Color]::Gray }
        [void]$list.Items.Add($item)
    }
    $list.EndUpdate()
    if ($select -ge 0 -and $select -lt $list.Items.Count) {
        $list.Items[$select].Selected = $true
        $list.Items[$select].Focused = $true
        $list.Items[$select].EnsureVisible()
        $list.Focus() | Out-Null
    }
    $folder = $txtFolder.Text.Trim()
    $existing = Join-Path $folder $MergedName
    if (Test-Path -LiteralPath $existing) { $script:LastPdf = $existing; $btnOpen.Enabled = $true; $btnOpenDir.Enabled = $true }
    $warn = @($script:Excluded | Where-Object { $_.Warn })
    $msg = "인쇄할 파일 $($script:Targets.Count)개"
    if ($warn.Count -gt 0) { $msg += " · 확인 필요 $($warn.Count)개 (빨간 줄)" }
    $lblStatus.Text = $msg + $script:OrderNote + " — 순서를 확인한 뒤 'PDF 합본 만들기'를 누르세요."
}

# 고른 파일을 옮기기 (to: 'up' / 'down' / 'top' / 'bottom')
function Move-Target([string]$to) {
    if ($list.SelectedIndices.Count -eq 0) {
        $lblStatus.Text = '순서를 바꿀 파일을 목록에서 먼저 클릭해 고르세요.'
        return
    }
    $i = $list.SelectedIndices[0]
    $n = $script:Targets.Count
    if ($i -ge $n) {
        $lblStatus.Text = '합본에서 빠지는 파일(번호 없음 등)은 순서를 바꿀 수 없습니다.'
        return
    }
    switch ($to) {
        'up'     { $j = $i - 1 }
        'down'   { $j = $i + 1 }
        'top'    { $j = 0 }
        'bottom' { $j = $n - 1 }
    }
    if ($j -lt 0 -or $j -ge $n -or $j -eq $i) { return }
    $arr = New-Object System.Collections.ArrayList
    $arr.AddRange(@($script:Targets))
    $item = $arr[$i]
    $arr.RemoveAt($i)
    $arr.Insert($j, $item)
    $script:Targets = $arr.ToArray()
    $cfg.orders[(Get-FolderKey $txtFolder.Text.Trim())] = @($script:Targets | ForEach-Object { $_.Name })
    Save-Config
    $script:OrderNote = ' · 직접 바꾼 순서 적용 중 (다음에 열어도 유지)'
    Show-TargetList $j
}

function Set-Row([int]$index, $pages, $status, [bool]$bad) {
    $item = $list.Items[$index]
    if ($null -ne $pages) { $item.SubItems[3].Text = $pages }
    if ($null -ne $status) { $item.SubItems[4].Text = $status }
    if ($bad) { $item.ForeColor = [System.Drawing.Color]::Firebrick } else { $item.ForeColor = [System.Drawing.SystemColors]::WindowText }
    $item.EnsureVisible()
    [System.Windows.Forms.Application]::DoEvents()
}

# 합본을 1쪽부터 열기
#  기본 PDF 프로그램이 엣지·크롬·웨일이면 주소 끝에 '#page=1'을 붙여 엽니다.
#  (이 브라우저들은 지난번에 보던 쪽을 기억해 그 쪽부터 열 수 있기 때문)
#  그 밖의 PDF 프로그램은 평소처럼 엽니다.
function Open-PdfFirstPage([string]$path) {
    try {
        $progId = (Get-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.pdf\UserChoice' -ErrorAction Stop).ProgId
        $cmd = (Get-ItemProperty -LiteralPath ("Registry::HKEY_CLASSES_ROOT\$progId\shell\open\command") -ErrorAction Stop).'(default)'
        $m = [regex]::Match($cmd, '^\s*"([^"]+)"|^\s*(\S+)')
        if ($m.Groups[1].Success) { $exe = $m.Groups[1].Value } else { $exe = $m.Groups[2].Value }
        $leaf = [IO.Path]::GetFileName($exe).ToLower()
        if (($leaf -in 'msedge.exe', 'chrome.exe', 'whale.exe') -and (Test-Path -LiteralPath $exe)) {
            $uri = ([Uri]$path).AbsoluteUri + '#page=1'
            Start-Process -FilePath $exe -ArgumentList ('"' + $uri + '"')
            return
        }
    } catch {}
    Start-Process -FilePath $path
}

# 완료 안내 창 (쪽수 줄은 파란 굵은 글씨)
function Show-DoneDialog([string]$path, [string]$pageText) {
    $d = New-Object System.Windows.Forms.Form
    $d.Text = $AppName
    $d.Font = $font
    $d.FormBorderStyle = 'FixedDialog'
    $d.MaximizeBox = $false; $d.MinimizeBox = $false
    $d.StartPosition = 'CenterParent'
    $d.AutoSize = $true; $d.AutoSizeMode = 'GrowAndShrink'
    $d.Padding = New-Object System.Windows.Forms.Padding(18, 14, 18, 12)
    $flow = New-Object System.Windows.Forms.FlowLayoutPanel
    $flow.FlowDirection = 'TopDown'; $flow.WrapContents = $false
    $flow.AutoSize = $true; $flow.AutoSizeMode = 'GrowAndShrink'
    $mk = {
        param($text, $color, $f, $gap)
        $l = New-Object System.Windows.Forms.Label
        $l.Text = $text; $l.AutoSize = $true
        $l.MaximumSize = New-Object System.Drawing.Size(560, 0)
        $l.Margin = New-Object System.Windows.Forms.Padding(0, 0, 0, $gap)
        if ($color) { $l.ForeColor = $color }
        if ($f) { $l.Font = $f }
        $flow.Controls.Add($l)
    }
    & $mk '합본을 만들었습니다.' $null $null 8
    & $mk $path $null $null 12
    & $mk ('한 부 = ' + $pageText) $blue $fontEm 12
    & $mk "이제 합본이 열립니다. 인쇄 창(Ctrl+P)에서`n · 매수: 필요한 부수 (예: 14)`n · 한 부씩 인쇄`n · 양면 인쇄(긴 쪽 넘기기)`n · 흑백`n을 고르고 인쇄하세요." $null $null 12
    $ok = New-Object System.Windows.Forms.Button
    $ok.Text = '확인'; $ok.Size = New-Object System.Drawing.Size(96, 32)
    $ok.DialogResult = 'OK'
    $ok.Anchor = 'Right'
    $flow.Controls.Add($ok)
    $d.Controls.Add($flow)
    $d.AcceptButton = $ok
    [void]$d.ShowDialog($form)
    $d.Dispose()
}

function Release-Com($o) {
    if ($null -ne $o) { try { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($o) } catch {} }
}

function Invoke-Build {
    Update-List
    if ($script:Targets.Count -eq 0) {
        [System.Windows.Forms.MessageBox]::Show("인쇄할 파일이 없습니다.`n파일 이름 맨 앞에 번호가 있는지 확인해 주세요.", $AppName) | Out-Null
        return
    }
    $warn = @($script:Excluded | Where-Object { $_.Warn })
    if ($warn.Count -gt 0) {
        $names = ($warn | Select-Object -First 8 | ForEach-Object { '· ' + $_.Name }) -join "`n"
        $ans = [System.Windows.Forms.MessageBox]::Show("다음 파일은 합본에서 빠집니다.`n`n$names`n`n오즈 파일은 PDF로 내려받아 번호를 붙여 넣어 주세요.`n그래도 계속할까요?", $AppName, 'YesNo', 'Warning')
        if ($ans -ne 'Yes') { return }
    }
    $folder = $txtFolder.Text.Trim()
    $padMode = Get-PadMode
    $cfg.folder = $folder; $cfg.pad = $padMode; $cfg.allSheets = $chkSheets.Checked
    Save-Config

    $btnMake.Enabled = $false; $btnRefresh.Enabled = $false; $btnFolder.Enabled = $false; $btnNew.Enabled = $false
    $orderPanel.Enabled = $false
    $form.Cursor = [System.Windows.Forms.Cursors]::WaitCursor
    $progress.Maximum = $script:Targets.Count
    $progress.Value = 0
    $lblStatus.Text = '변환 중입니다. 한글·엑셀이 뒤에서 잠깐 열렸다 닫힙니다. 잠시만 기다려 주세요…'
    [System.Windows.Forms.Application]::DoEvents()

    $tmp = Join-Path $env:TEMP ('agenda_print_' + (Get-Date -Format 'yyyyMMddHHmmss'))
    New-Item -ItemType Directory -Path $tmp -Force | Out-Null
    $xl = $null; $hwp = $null
    $items = New-Object System.Collections.ArrayList
    $failed = New-Object System.Collections.ArrayList
    try {
        for ($i = 0; $i -lt $script:Targets.Count; $i++) {
            $t = $script:Targets[$i]
            Set-Row $i $null '변환 중…' $false
            $base = Join-Path $tmp ('{0:D3}' -f $i)
            try {
                switch ($t.Kind) {
                    'PDF' { $pdfs = @($t.Path) }
                    '엑셀' {
                        if ($null -eq $xl) {
                            $xl = New-Object -ComObject 'Excel.Application'
                            $xl.Visible = $false
                            $xl.DisplayAlerts = $false
                            try { $xl.AskToUpdateLinks = $false } catch {}
                        }
                        $pdfs = @(Convert-Excel $xl $t.Path $base $chkSheets.Checked)
                    }
                    '한글' {
                        if ($null -eq $hwp) {
                            $hwp = Start-Hwp
                            $script:HwpShift = Measure-HwpShift $hwp $tmp
                        }
                        $pdfs = @(Convert-Hwp $hwp $t.Path $base)
                    }
                }
                $pages = 0
                foreach ($p in $pdfs) { $pages += [PdfTool]::PageCount($p) }
                [void]$items.Add([pscustomobject]@{ Index = $i; Pdfs = $pdfs; Main = $t.Main; Pages = $pages; Blank = 0 })
                Set-Row $i "$pages`쪽" '변환 완료' $false
            } catch {
                $msg = $_.Exception.Message
                [void]$failed.Add([pscustomobject]@{ Name = $t.Name; Error = $msg })
                Set-Row $i '' ('실패: ' + $msg) $true
            }
            $progress.Value = $i + 1
            $lblStatus.Text = "변환 중… ($($i + 1)/$($script:Targets.Count))"
            [System.Windows.Forms.Application]::DoEvents()
        }
    } finally {
        if ($null -ne $xl) { try { $xl.Quit() } catch {}; Release-Com $xl }
        if ($null -ne $hwp) { try { $hwp.Quit() } catch {}; Release-Com $hwp }
        [GC]::Collect(); [GC]::WaitForPendingFinalizers()
    }

    try {
        if ($failed.Count -gt 0) {
            $names = ($failed | Select-Object -First 6 | ForEach-Object { '· ' + $_.Name + "`n   (" + $_.Error + ')' }) -join "`n"
            if ($items.Count -eq 0) {
                [System.Windows.Forms.MessageBox]::Show("파일을 PDF로 바꾸지 못했습니다.`n`n$names", $AppName, 'OK', 'Error') | Out-Null
                $lblStatus.Text = '중단했습니다. 실패한 파일을 확인해 주세요.'
                return
            }
            $ans = [System.Windows.Forms.MessageBox]::Show("다음 파일을 PDF로 바꾸지 못했습니다.`n`n$names`n`n이 파일을 빼고 합본을 만들까요?`n('아니요'를 누르면 중단합니다)", $AppName, 'YesNo', 'Warning')
            if ($ans -ne 'Yes') { $lblStatus.Text = '중단했습니다. 실패한 파일을 확인해 주세요.'; return }
        }

        # 합칠 목록 + 빈 페이지
        $parts = New-Object System.Collections.ArrayList
        $groupPages = 0
        for ($k = 0; $k -lt $items.Count; $k++) {
            $it = $items[$k]
            foreach ($p in $it.Pdfs) { [void]$parts.Add($p) }
            $groupPages += $it.Pages
            if ($padMode -eq 'file') {
                if ($it.Pages % 2 -eq 1) { [void]$parts.Add('*BLANK*'); $it.Blank = 1 }
            } elseif ($padMode -eq 'group') {
                $isLast = ($k -eq $items.Count - 1) -or ($items[$k + 1].Main -ne $it.Main)
                if ($isLast) {
                    if ($groupPages % 2 -eq 1) { [void]$parts.Add('*BLANK*'); $it.Blank = 1 }
                    $groupPages = 0
                }
            }
        }

        $folderFull = (Resolve-Path -LiteralPath $folder).ProviderPath
        $out = Join-Path $folderFull $MergedName
        $lblStatus.Text = 'PDF를 합치는 중…'
        [System.Windows.Forms.Application]::DoEvents()
        $tmpOut = Join-Path $tmp 'merged.pdf'
        $total = [PdfTool]::Merge([string[]]$parts.ToArray(), $tmpOut)
        while ($true) {
            try { Copy-Item -LiteralPath $tmpOut -Destination $out -Force; break } catch {
                $ans = [System.Windows.Forms.MessageBox]::Show("'$MergedName' 파일이 열려 있어 덮어쓸 수 없습니다.`n`nPDF 보기 창(Edge 등)을 닫은 뒤 '다시 시도'를 누르세요.", $AppName, 'RetryCancel', 'Warning')
                if ($ans -ne 'Retry') { $lblStatus.Text = '합본 저장을 취소했습니다.'; return }
            }
        }

        foreach ($it in $items) {
            $p = "$($it.Pages)쪽"
            if ($it.Blank) { $p += ' +빈1' }
            Set-Row $it.Index $p '합본에 넣음' $false
        }
        $script:LastPdf = $out
        $btnOpen.Enabled = $true; $btnOpenDir.Enabled = $true
        $sheets = [Math]::Ceiling($total / 2)
        $blankPages = 0; $contentPages = 0
        foreach ($it in $items) { $blankPages += $it.Blank; $contentPages += $it.Pages }
        $pageText = "$total`쪽 (내용 $contentPages`쪽 + 빈 쪽 $blankPages`쪽)"
        $lblStatus.Text = "완료! 한 부 = $pageText · 양면이면 종이 $sheets`장 → $out"
        Show-DoneDialog $out $pageText
        Open-PdfFirstPage $out
    } catch {
        Write-ErrorLog ($_ | Out-String)
        [System.Windows.Forms.MessageBox]::Show("합본을 만드는 중 문제가 생겼습니다.`n`n$($_.Exception.Message)", $AppName, 'OK', 'Error') | Out-Null
        $lblStatus.Text = '문제가 생겼습니다. 프로그램 폴더의 오류기록.txt를 확인해 주세요.'
    } finally {
        Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
        $btnMake.Enabled = $true; $btnRefresh.Enabled = $true; $btnFolder.Enabled = $true; $btnNew.Enabled = $true
        $orderPanel.Enabled = $true
        $form.Cursor = [System.Windows.Forms.Cursors]::Default
    }
}

$btnFolder.Add_Click({
    $dlg = New-Object System.Windows.Forms.FolderBrowserDialog
    $dlg.Description = '합칠 파일이 들어 있는 폴더를 고르세요'
    if ($txtFolder.Text -and (Test-Path -LiteralPath $txtFolder.Text)) { $dlg.SelectedPath = $txtFolder.Text }
    if ($dlg.ShowDialog() -eq 'OK') { $txtFolder.Text = $dlg.SelectedPath; Update-List }
})
$btnRefresh.Add_Click({ Update-List })
# 새로 시작: 화면(폴더 칸·목록)만 비웁니다. 파일은 지우지 않습니다.
$btnNew.Add_Click({
    $txtFolder.Text = ''
    $list.Items.Clear()
    $script:Targets = @(); $script:Excluded = @(); $script:LastPdf = $null
    $btnOpen.Enabled = $false; $btnOpenDir.Enabled = $false
    $progress.Value = 0
    $cfg.folder = ''; Save-Config
    $lblStatus.Text = '새로 시작합니다. 합칠 파일이 들어 있는 폴더를 고르세요. (폴더 안의 파일은 그대로입니다)'
})
$btnUp.Add_Click({ Move-Target 'up' })
$btnDown.Add_Click({ Move-Target 'down' })
$btnTop.Add_Click({ Move-Target 'top' })
$btnBottom.Add_Click({ Move-Target 'bottom' })
$btnResetOrder.Add_Click({
    $key = Get-FolderKey $txtFolder.Text.Trim()
    if ($cfg.orders.ContainsKey($key)) { $cfg.orders.Remove($key); Save-Config }
    Update-List
    $lblStatus.Text = '번호 순서로 되돌렸습니다.'
})
$list.Add_KeyDown({
    if ($_.Alt -and $_.KeyCode -eq 'Up')   { Move-Target 'up';   $_.Handled = $true; $_.SuppressKeyPress = $true }
    if ($_.Alt -and $_.KeyCode -eq 'Down') { Move-Target 'down'; $_.Handled = $true; $_.SuppressKeyPress = $true }
})
$btnMake.Add_Click({
    try { Invoke-Build } catch {
        Write-ErrorLog ($_ | Out-String)
        [System.Windows.Forms.MessageBox]::Show("문제가 생겼습니다.`n`n$($_.Exception.Message)", $AppName) | Out-Null
    }
})
$btnOpen.Add_Click({ if ($script:LastPdf) { Open-PdfFirstPage $script:LastPdf } })
$btnOpenDir.Add_Click({ if ($script:LastPdf) { Start-Process -FilePath 'explorer.exe' -ArgumentList ('/select,"' + $script:LastPdf + '"') } })
$txtFolder.Add_KeyDown({ if ($_.KeyCode -eq 'Enter') { Update-List } })

$form.Add_Shown({
    $guide.SelectionStart = 0; $guide.SelectionLength = 0
    if ($txtFolder.Text) { Update-List }
    $form.Activate(); $btnMake.Focus() | Out-Null
})
[void]$form.ShowDialog()
