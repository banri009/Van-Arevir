import React, { useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Camera,
  ChevronRight,
  ClipboardPaste,
  FileCode2,
  FileText,
  Globe,
  Image as ImageIcon,
  Package,
  Paperclip,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { InternetImageResult, MessageAttachment } from '../types/chat';
import { parseApkFile } from '../utils/apkParser';
import {
  compressImageFile,
  detectJsonString,
  extractExcelData,
  extractPdfText,
  fetchImageAsDataUrl,
  inspectLink,
  searchInternetImages,
  validateJsonDetailed,
} from '../utils/aiClient';

interface AttachSheetProps {
  open: boolean;
  onClose: () => void;
  onAttach: (attachment: MessageAttachment) => void;
  onOpenApkStudio?: (file?: File) => void;
  recentPhotos: MessageAttachment[];
  initialFocusImages?: boolean;
}

const SUGGESTED_IMAGE_TOPICS = [
  'Poco X6 Pro',
  'Circuit board',
  'Mountain sunset',
  'Architecture',
];

export const AttachSheet: React.FC<AttachSheetProps> = ({
  open,
  onClose,
  onAttach,
  onOpenApkStudio,
  recentPhotos,
}) => {
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const apkRef = useRef<HTMLInputElement>(null);

  const [linkInput, setLinkInput] = useState('');
  const [loadingLink, setLoadingLink] = useState(false);
  const [parsingDoc, setParsingDoc] = useState<'' | 'pdf' | 'excel' | 'image' | 'apk'>('');
  const [imageQuery, setImageQuery] = useState('');
  const [searchingImages, setSearchingImages] = useState(false);
  const [internetImages, setInternetImages] = useState<InternetImageResult[]>([]);
  const [attachingImageUrl, setAttachingImageUrl] = useState<string | null>(null);
  const [pasteText, setPasteText] = useState('');
  const [showManualPaste, setShowManualPaste] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    setErrorMsg('');
    setParsingDoc('image');
    try {
      for (const file of files) {
        const compressed = await compressImageFile(file);
        onAttach({
          id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          kind: 'image',
          name: file.name || 'photo.jpg',
          mimeType: compressed.mimeType,
          dataUrl: compressed.dataUrl,
          sizeBytes: compressed.sizeBytes,
        });
      }
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to process image.');
    } finally {
      setParsingDoc('');
    }
  };

  const handleCodeFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    setErrorMsg('');
    try {
      for (const file of files) {
        const lower = file.name.toLowerCase();
        if (lower.endsWith('.pdf') || file.type === 'application/pdf') {
          setParsingDoc('pdf');
          const base64Data = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('Failed to read PDF file.'));
            reader.readAsDataURL(file);
          });
          const extracted = await extractPdfText(base64Data);
          onAttach({
            id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            kind: 'pdf',
            name: file.name,
            content: extracted.text,
            sizeBytes: file.size,
            lineCount: extracted.text.split('\n').length,
            pageCount: extracted.totalPages,
          });
        } else if (/\.(xlsx|xls|xlsm|xlsb|ods|csv)$/i.test(lower)) {
          setParsingDoc('excel');
          const base64Data = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('Failed to read spreadsheet file.'));
            reader.readAsDataURL(file);
          });
          const extracted = await extractExcelData(base64Data, file.name);
          onAttach({
            id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            kind: 'excel',
            name: file.name,
            content: extracted.text,
            sizeBytes: file.size,
            lineCount: extracted.text.split('\n').length,
            excelMeta: {
              fileName: extracted.fileName,
              sheetCount: extracted.sheetCount,
              totalRows: extracted.totalRows,
              sheets: extracted.sheets,
            },
          });
        } else if (/\.(apk|xapk|apkm)$/i.test(lower)) {
          setParsingDoc('apk');
          const parsedApk = await parseApkFile(file, file.name);
          onAttach({
            id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            kind: 'apk',
            name: file.name,
            content: parsedApk.summaryText,
            sizeBytes: file.size,
            lineCount: parsedApk.summaryText.split('\n').length,
            apkMeta: {
              packageName: parsedApk.manifest.packageName,
              appLabel: parsedApk.manifest.appLabel,
              versionName: parsedApk.manifest.versionName,
              versionCode: parsedApk.manifest.versionCode,
              minSdkVersion: parsedApk.manifest.minSdkVersion,
              targetSdkVersion: parsedApk.manifest.targetSdkVersion,
              framework: parsedApk.framework,
              fileCount: parsedApk.entries.length,
              permissionsCount: parsedApk.manifest.permissions.length,
              nativeAbis: parsedApk.nativeAbis,
            },
          });
        } else {
          const text = await file.text();
          const check = validateJsonDetailed(text);
          const isJsonFile = lower.endsWith('.json') || check.valid;
          onAttach({
            id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            kind: isJsonFile ? 'json' : 'code',
            name: file.name,
            content: check.valid ? check.formatted : text,
            sizeBytes: file.size,
            lineCount: check.lineCount,
          });
        }
      }
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to import file.');
    } finally {
      setParsingDoc('');
    }
  };

  const handlePasteClipboard = async () => {
    setErrorMsg('');
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip.trim()) {
        setShowManualPaste(true);
        return;
      }
      const detected = detectJsonString(clip);
      onAttach({
        id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        kind: detected.isJson ? 'json' : 'code',
        name: detected.isJson ? 'pasted-payload.json' : 'pasted-snippet.txt',
        content: detected.formatted,
        sizeBytes: new Blob([detected.formatted]).size,
        lineCount: detected.lineCount,
        isPasted: true,
      });
      onClose();
    } catch {
      setShowManualPaste(true);
    }
  };

  const handleManualPasteSubmit = () => {
    if (!pasteText.trim()) return;
    const check = validateJsonDetailed(pasteText);
    const isJson = check.valid || check.looksLikeJson;
    onAttach({
      id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      kind: isJson ? 'json' : 'code',
      name: isJson ? 'pasted-payload.json' : 'pasted-snippet.txt',
      content: check.valid ? check.formatted : pasteText,
      sizeBytes: new Blob([check.valid ? check.formatted : pasteText]).size,
      lineCount: check.lineCount,
      isPasted: true,
    });
    setPasteText('');
    setShowManualPaste(false);
    onClose();
  };

  const liveJsonCheck = pasteText.trim() ? validateJsonDetailed(pasteText) : null;

  const handleAttachLink = async () => {
    const trimmed = linkInput.trim();
    if (!trimmed) return;
    const normalized =
      trimmed.startsWith('http://') || trimmed.startsWith('https://')
        ? trimmed
        : `https://${trimmed}`;

    setLoadingLink(true);
    setErrorMsg('');
    try {
      const meta = await inspectLink(normalized);
      onAttach({
        id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        kind: 'link',
        name: meta.title || normalized,
        linkMeta: meta,
      });
      setLinkInput('');
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to inspect link.');
    } finally {
      setLoadingLink(false);
    }
  };

  const handleSearchInternetImages = async (customQuery?: string) => {
    const q = (customQuery ?? imageQuery).trim();
    if (!q) return;
    if (customQuery) setImageQuery(customQuery);
    setSearchingImages(true);
    setErrorMsg('');
    try {
      const results = await searchInternetImages(q);
      setInternetImages(results);
      if (results.length === 0) {
        setErrorMsg(`No internet photos found for "${q}". Try another keyword.`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Image search failed.');
    } finally {
      setSearchingImages(false);
    }
  };

  const handleSelectInternetImage = async (img: InternetImageResult) => {
    setAttachingImageUrl(img.thumbUrl);
    setErrorMsg('');
    try {
      const data = await fetchImageAsDataUrl(img.thumbUrl);
      onAttach({
        id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        kind: 'image',
        name: `${img.title.slice(0, 32)}.jpg`,
        mimeType: data.mimeType,
        dataUrl: data.dataUrl,
        sizeBytes: data.sizeBytes,
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not attach image.');
    } finally {
      setAttachingImageUrl(null);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/45 dark:bg-black/70 backdrop-blur-sm"
          />

          <motion.div
            initial={{ y: '100%', opacity: 0.6 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: '100%', opacity: 0 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-10 w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.1] shadow-2xl p-5 pb-safe max-h-[90dvh] overflow-y-auto"
          >
            <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto mb-4 sm:hidden" />

            <div className="flex items-center justify-between mb-5">
              <button
                type="button"
                onClick={onClose}
                aria-label="Close attach sheet"
                className="min-h-[44px] min-w-[44px] rounded-full bg-slate-100 dark:bg-white/[0.06] hover:bg-slate-200/80 dark:hover:bg-white/[0.1] flex items-center justify-center text-slate-600 dark:text-slate-300 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Attach to message
              </h2>
              <div className="w-[44px]" />
            </div>

            {errorMsg && (
              <div className="mb-4 rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-200">
                {errorMsg}
              </div>
            )}

            {/* Top 3 Action Tiles */}
            <div className="grid grid-cols-3 gap-3 mb-6">
              <button
                type="button"
                onClick={() => cameraRef.current?.click()}
                className="min-h-[86px] rounded-2xl bg-slate-50 dark:bg-[#1A2129] hover:bg-slate-100 dark:hover:bg-[#212A34] border border-slate-200/85 dark:border-white/[0.08] p-3 flex flex-col items-center justify-center gap-2 transition-colors active:scale-[0.98]"
              >
                <div className="w-10 h-10 rounded-full bg-white dark:bg-white/[0.06] border border-slate-200/70 dark:border-transparent flex items-center justify-center text-slate-700 dark:text-slate-200 shadow-xs">
                  <Camera className="w-5 h-5" />
                </div>
                <span className="text-xs font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                  Camera
                </span>
              </button>

              <button
                type="button"
                onClick={() => galleryRef.current?.click()}
                className="min-h-[86px] rounded-2xl bg-slate-50 dark:bg-[#1A2129] hover:bg-slate-100 dark:hover:bg-[#212A34] border border-slate-200/85 dark:border-white/[0.08] p-3 flex flex-col items-center justify-center gap-2 transition-colors active:scale-[0.98]"
              >
                <div className="w-10 h-10 rounded-full bg-white dark:bg-white/[0.06] border border-slate-200/70 dark:border-transparent flex items-center justify-center text-slate-700 dark:text-slate-200 shadow-xs">
                  <ImageIcon className="w-5 h-5" />
                </div>
                <span className="text-xs font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                  {parsingDoc === 'image' ? 'Processing...' : 'Photo Library'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="min-h-[86px] rounded-2xl bg-slate-50 dark:bg-[#1A2129] hover:bg-slate-100 dark:hover:bg-[#212A34] border border-slate-200/85 dark:border-white/[0.08] p-3 flex flex-col items-center justify-center gap-2 transition-colors active:scale-[0.98]"
              >
                <div className="w-10 h-10 rounded-full bg-[var(--accent-solid)] flex items-center justify-center text-[var(--accent-on-solid)] shadow-xs">
                  <Paperclip className="w-5 h-5" />
                </div>
                <span className="text-xs font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                  {parsingDoc === 'pdf'
                    ? 'Reading PDF...'
                    : parsingDoc === 'excel'
                    ? 'Reading Excel...'
                    : parsingDoc === 'apk'
                    ? 'Reading APK...'
                    : 'Files / APK / PDF'}
                </span>
              </button>
            </div>

            <input
              ref={cameraRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={handleImagePick}
            />
            <input
              ref={galleryRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={handleImagePick}
            />
            <input
              ref={fileRef}
              type="file"
              accept=".apk,.xapk,.apkm,.xlsx,.xls,.xlsm,.xlsb,.ods,.json,.pdf,.ts,.tsx,.js,.jsx,.py,.txt,.log,.md,.csv,.xml,.yaml,.yml,application/vnd.android.package-archive,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
              multiple
              className="hidden"
              onChange={handleCodeFilePick}
            />
            <input
              ref={apkRef}
              type="file"
              accept=".apk,.xapk,.apkm,.zip,application/vnd.android.package-archive"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file && onOpenApkStudio) {
                  onOpenApkStudio(file);
                  onClose();
                }
              }}
            />

            {/* Search & Suggest Internet Pictures */}
            <div className="mb-5">
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Suggest pictures from internet
                </p>
                <span className="text-[11px] text-slate-400 dark:text-slate-500">Tap to attach</span>
              </div>

              <div className="flex items-center gap-2 mb-2.5">
                <div className="flex-1 flex items-center gap-2 rounded-xl bg-slate-100/80 dark:bg-[#1A2129] border border-slate-200/85 dark:border-white/[0.08] px-3 min-h-[44px]">
                  <Search className="w-4 h-4 text-slate-400 shrink-0" />
                  <input
                    type="text"
                    value={imageQuery}
                    onChange={(e) => setImageQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleSearchInternetImages();
                      }
                    }}
                    placeholder="Search internet photos..."
                    className="w-full bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => handleSearchInternetImages()}
                  disabled={searchingImages || !imageQuery.trim()}
                  className="min-h-[44px] px-4 rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-40 text-[var(--accent-on-solid)] text-xs font-medium transition-colors whitespace-nowrap shrink-0"
                >
                  {searchingImages ? 'Finding...' : 'Find'}
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5 mb-2.5">
                {SUGGESTED_IMAGE_TOPICS.map((topic) => (
                  <button
                    key={topic}
                    type="button"
                    onClick={() => handleSearchInternetImages(topic)}
                    className="min-h-[32px] px-2.5 rounded-full bg-slate-100 dark:bg-[#1A2129] hover:bg-slate-200/80 dark:hover:bg-[#232D38] border border-slate-200/85 dark:border-white/[0.08] text-[11px] text-slate-600 dark:text-slate-300 transition-colors whitespace-nowrap"
                  >
                    {topic}
                  </button>
                ))}
              </div>

              {internetImages.length > 0 && (
                <div className="grid grid-cols-3 gap-2 max-h-56 overflow-y-auto pr-1">
                  {internetImages.map((img) => {
                    const isBusy = attachingImageUrl === img.thumbUrl;
                    return (
                      <button
                        key={img.url}
                        type="button"
                        disabled={Boolean(attachingImageUrl)}
                        onClick={() => handleSelectInternetImage(img)}
                        className="group relative aspect-square rounded-xl overflow-hidden bg-slate-100 dark:bg-[#0B0E11] border border-slate-200/85 dark:border-white/[0.08] hover:border-[var(--accent-border)] transition-colors"
                      >
                        <img
                          src={img.thumbUrl}
                          alt={img.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent p-1.5 text-left">
                          <div className="text-[10px] text-slate-100 truncate">
                            {isBusy ? 'Attaching...' : img.title}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Inspect Link Section */}
            <div className="mb-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
                Inspect webpage or API link
              </p>
              <div className="flex items-center gap-2">
                <div className="flex-1 flex items-center gap-2 rounded-xl bg-slate-100/80 dark:bg-[#1A2129] border border-slate-200/85 dark:border-white/[0.08] px-3 min-h-[44px]">
                  <Globe className="w-4 h-4 text-slate-400 shrink-0" />
                  <input
                    type="url"
                    value={linkInput}
                    onChange={(e) => setLinkInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAttachLink();
                      }
                    }}
                    placeholder="https://example.com/docs"
                    className="w-full bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleAttachLink}
                  disabled={loadingLink || !linkInput.trim()}
                  className="min-h-[44px] px-4 rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-40 text-[var(--accent-on-solid)] text-xs font-medium transition-colors whitespace-nowrap shrink-0"
                >
                  {loadingLink ? 'Reading...' : 'Attach'}
                </button>
              </div>
            </div>

            {/* Code & Files */}
            <div className="mb-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">Code &amp; files</p>
              <div className="rounded-2xl bg-slate-50 dark:bg-[#1A2129] border border-slate-200/85 dark:border-white/[0.08] divide-y divide-slate-200/75 dark:divide-white/[0.06] overflow-hidden">
                <button
                  type="button"
                  onClick={handlePasteClipboard}
                  className="w-full min-h-[56px] px-3.5 py-3 flex items-center gap-3 text-left hover:bg-slate-100 dark:hover:bg-white/[0.04] transition-colors"
                >
                  <div className="w-9 h-9 rounded-xl bg-white dark:bg-white/[0.06] border border-slate-200/70 dark:border-transparent flex items-center justify-center text-[var(--accent-text)] shrink-0 shadow-xs">
                    <ClipboardPaste className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      Paste from clipboard
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
                      Auto-formats JSON or attaches raw code
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="w-full min-h-[56px] px-3.5 py-3 flex items-center gap-3 text-left hover:bg-slate-100 dark:hover:bg-white/[0.04] transition-colors"
                >
                  <div className="w-9 h-9 rounded-xl bg-white dark:bg-white/[0.06] border border-slate-200/70 dark:border-transparent flex items-center justify-center text-slate-600 dark:text-slate-300 shrink-0 shadow-xs">
                    <FileText className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      Import local file
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
                      .apk, .xlsx, .pdf, .json, .csv, .ts, .py, .txt
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                </button>
                {onOpenApkStudio && (
                  <button
                    type="button"
                    onClick={() => apkRef.current?.click()}
                    className="w-full min-h-[56px] px-3.5 py-3 flex items-center gap-3 text-left hover:bg-slate-100 dark:hover:bg-white/[0.04] transition-colors"
                  >
                    <div className="w-9 h-9 rounded-xl bg-white dark:bg-white/[0.06] border border-slate-200/70 dark:border-transparent flex items-center justify-center text-[var(--accent-text)] shrink-0 shadow-xs">
                      <Package className="w-4 h-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                        Open .APK in APK Viewer &amp; Editor
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
                        Inspect manifest, swap icons, tweak assets &amp; repack
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowManualPaste((s) => !s)}
                  className="w-full min-h-[56px] px-3.5 py-3 flex items-center gap-3 text-left hover:bg-slate-100 dark:hover:bg-white/[0.04] transition-colors"
                >
                  <div className="w-9 h-9 rounded-xl bg-white dark:bg-white/[0.06] border border-slate-200/70 dark:border-transparent flex items-center justify-center text-[var(--accent-text)] shrink-0 shadow-xs">
                    <FileCode2 className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      JSON Checker &amp; Editor
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
                      Validate syntax, format &amp; inspect line errors
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                </button>
              </div>
            </div>

            {showManualPaste && (
              <div className="mb-5 rounded-2xl bg-slate-50 dark:bg-[#1A2129] border border-slate-200/85 dark:border-white/[0.1] p-3.5">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <FileCode2 className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                    JSON Checker / Paste Code
                  </span>
                  <div className="flex items-center gap-2">
                    {liveJsonCheck?.valid && (
                      <button
                        type="button"
                        onClick={() => setPasteText(liveJsonCheck.formatted)}
                        className="text-xs text-[var(--accent-text)] hover:opacity-80 font-medium"
                      >
                        Format
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowManualPaste(false)}
                      className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
                <textarea
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  rows={5}
                  placeholder='{"event": "invoice.paid", "items": [1, 2]}'
                  className="w-full rounded-xl bg-white dark:bg-[#0B0E11] border border-slate-200/85 dark:border-white/[0.08] p-2.5 text-xs font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:outline-none focus:border-[var(--accent-border)]"
                />
                {liveJsonCheck && (
                  <div
                    className={`mt-2 rounded-xl px-3 py-2 text-[11px] font-mono border ${
                      liveJsonCheck.valid
                        ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
                        : 'bg-rose-50 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/25 text-rose-700 dark:text-rose-200'
                    }`}
                  >
                    {liveJsonCheck.valid
                      ? `Valid JSON · ${liveJsonCheck.summary} · ${liveJsonCheck.lineCount} lines`
                      : `Invalid JSON${
                          liveJsonCheck.errorLine
                            ? ` (Line ${liveJsonCheck.errorLine}, Col ${liveJsonCheck.errorColumn ?? 1})`
                            : ''
                        }: ${liveJsonCheck.errorMessage}`}
                  </div>
                )}
                <button
                  type="button"
                  onClick={handleManualPasteSubmit}
                  disabled={!pasteText.trim()}
                  className="mt-2.5 w-full min-h-[42px] rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-40 text-xs font-medium text-[var(--accent-on-solid)] transition-colors"
                >
                  Attach Payload
                </button>
              </div>
            )}

            {/* Recent Workspace Photos */}
            {recentPhotos.length > 0 && (
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Recent workspace photos
                  </span>
                  <span className="text-xs text-slate-400 dark:text-slate-500 tabular-nums">
                    {recentPhotos.length} {recentPhotos.length === 1 ? 'item' : 'items'}
                  </span>
                </div>
                <div className="space-y-2">
                  {recentPhotos.slice(0, 4).map((photo) => (
                    <div
                      key={photo.id}
                      className="rounded-2xl bg-slate-50 dark:bg-[#1A2129] border border-slate-200/85 dark:border-white/[0.08] p-2.5 flex items-center gap-3"
                    >
                      <img
                        src={photo.dataUrl}
                        alt={photo.name}
                        referrerPolicy="no-referrer"
                        className="w-12 h-12 rounded-xl object-cover bg-slate-200 dark:bg-[#0B0E11] shrink-0"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                          {photo.name}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          Saved in chat history
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onAttach({
                            ...photo,
                            id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                          });
                          onClose();
                        }}
                        aria-label={`Attach ${photo.name}`}
                        className="min-h-[40px] min-w-[40px] rounded-full bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-[var(--accent-on-solid)] flex items-center justify-center transition-colors shrink-0"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
