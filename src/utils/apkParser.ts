import JSZip from 'jszip';

export type ApkFileCategory =
  | 'manifest'
  | 'web'
  | 'image'
  | 'xml'
  | 'dex'
  | 'native'
  | 'config'
  | 'signature'
  | 'other';

export interface ApkFileEntry {
  path: string;
  name: string;
  compressedSize: number;
  uncompressedSize: number;
  category: ApkFileCategory;
  isTextEditable: boolean;
  isImage: boolean;
  isBinaryXml: boolean;
  extension: string;
}

export interface ApkDexSummary {
  path: string;
  version: string;
  fileSize: number;
  stringCount: number;
  typeCount: number;
  methodCount: number;
  classCount: number;
}

export interface ApkManifestInfo {
  packageName: string;
  versionName: string;
  versionCode: string;
  minSdkVersion: string;
  targetSdkVersion: string;
  compileSdkVersion: string;
  appLabel: string;
  iconRef: string;
  debuggable: boolean | null;
  allowBackup: boolean | null;
  usesCleartextTraffic: boolean | null;
  permissions: string[];
  activities: string[];
  services: string[];
  receivers: string[];
  providers: string[];
  decodedXml: string;
  decodeWarning?: string;
}

export interface ParsedApkBundle {
  fileName: string;
  fileSize: number;
  parsedAt: number;
  framework:
    | 'Capacitor / Ionic'
    | 'Cordova'
    | 'Flutter'
    | 'React Native'
    | 'Unity'
    | 'Native Android';
  webRootDir: string | null;
  webIndexPath: string | null;
  capacitorConfigPath: string | null;
  capacitorConfigJson: Record<string, unknown> | null;
  appIconPath: string | null;
  appIconDataUrl: string | null;
  manifest: ApkManifestInfo;
  dexFiles: ApkDexSummary[];
  nativeAbis: string[];
  signatureFiles: string[];
  hasV2OrV3BlockHint: boolean;
  entries: ApkFileEntry[];
  totalUncompressedBytes: number;
  summaryText: string;
  zip: JSZip;
}

const TEXT_EXTENSIONS = new Set([
  'html',
  'htm',
  'css',
  'scss',
  'js',
  'mjs',
  'cjs',
  'ts',
  'tsx',
  'jsx',
  'json',
  'txt',
  'md',
  'svg',
  'xml',
  'yaml',
  'yml',
  'properties',
  'pro',
  'cfg',
  'ini',
  'glsl',
  'frag',
  'vert',
  'mf',
  'sf',
]);

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'ico']);

export function sanitizeZipPath(rawPath: string): string | null {
  const normalized = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized) return null;
  const segments = normalized.split('/').filter(Boolean);
  if (segments.length === 0) return null;
  for (const seg of segments) {
    if (seg === '.' || seg === '..' || seg.includes('\0')) {
      return null;
    }
  }
  return segments.join('/');
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val >= 10 || idx === 0 ? Math.round(val) : val.toFixed(1)} ${units[idx]}`;
}

export function isBinaryXmlBuffer(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 8) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const type = view.getUint16(0, true);
  return type === 0x0003; // RES_XML_TYPE
}

function readUtf16Le(bytes: Uint8Array, offset: number, charCount: number): string {
  const maxBytes = Math.min(bytes.byteLength - offset, charCount * 2);
  let out = '';
  for (let i = 0; i + 1 < maxBytes; i += 2) {
    const code = bytes[offset + i] | (bytes[offset + i + 1] << 8);
    if (code === 0) break;
    out += String.fromCharCode(code);
  }
  return out;
}

function readAxmlStringPool(
  bytes: Uint8Array,
  view: DataView,
  chunkStart: number,
  chunkSize: number
): string[] {
  if (chunkStart + 28 > bytes.byteLength) return [];
  const headerSize = view.getUint16(chunkStart + 2, true);
  const stringCount = view.getUint32(chunkStart + 8, true);
  const flags = view.getUint32(chunkStart + 16, true);
  const stringsStart = chunkStart + view.getUint32(chunkStart + 20, true);
  const isUtf8 = (flags & (1 << 8)) !== 0;

  const offsetsBase = chunkStart + headerSize;
  const chunkEnd = Math.min(bytes.byteLength, chunkStart + chunkSize);
  const decoder = new TextDecoder('utf-8', { fatal: false });
  const strings: string[] = [];

  for (let i = 0; i < stringCount; i++) {
    const offPos = offsetsBase + i * 4;
    if (offPos + 4 > chunkEnd) break;
    const relOff = view.getUint32(offPos, true);
    const strPos = stringsStart + relOff;
    if (strPos < chunkStart || strPos >= chunkEnd) {
      strings.push('');
      continue;
    }

    if (isUtf8) {
      let p = strPos;
      // UTF-16 char length (varint 1 or 2 bytes)
      if (p < chunkEnd) {
        const b = bytes[p++];
        if ((b & 0x80) !== 0 && p < chunkEnd) p++;
      }
      // UTF-8 byte length (varint 1 or 2 bytes)
      let byteLen = 0;
      if (p < chunkEnd) {
        const b = bytes[p++];
        if ((b & 0x80) !== 0 && p < chunkEnd) {
          byteLen = ((b & 0x7f) << 8) | bytes[p++];
        } else {
          byteLen = b;
        }
      }
      const end = Math.min(chunkEnd, p + byteLen);
      strings.push(decoder.decode(bytes.subarray(p, end)));
    } else {
      if (strPos + 2 > chunkEnd) {
        strings.push('');
        continue;
      }
      let len = view.getUint16(strPos, true);
      let dataStart = strPos + 2;
      if ((len & 0x8000) !== 0 && strPos + 4 <= chunkEnd) {
        len = ((len & 0x7fff) << 16) | view.getUint16(strPos + 2, true);
        dataStart = strPos + 4;
      }
      strings.push(readUtf16Le(bytes, dataStart, len));
    }
  }

  return strings;
}

const ANDROID_ATTR_ID_FALLBACK: Record<number, string> = {
  0x01010000: 'theme',
  0x01010001: 'label',
  0x01010002: 'icon',
  0x01010003: 'name',
  0x01010006: 'permission',
  0x0101000f: 'debuggable',
  0x01010010: 'enabled',
  0x01010011: 'exported',
  0x01010014: 'process',
  0x0101001b: 'authorities',
  0x0101001e: 'screenOrientation',
  0x01010020: 'launchMode',
  0x01010021: 'configChanges',
  0x0101020c: 'minSdkVersion',
  0x0101021b: 'versionCode',
  0x0101021c: 'versionName',
  0x01010270: 'targetSdkVersion',
  0x01010280: 'allowBackup',
  0x010104ec: 'roundIcon',
  0x0101052c: 'usesCleartextTraffic',
  0x01010572: 'compileSdkVersion',
};

function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeXmlText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function formatAxmlTypedValue(
  type: number,
  data: number,
  rawStringIndex: number,
  strings: string[]
): string {
  if (rawStringIndex !== -1 && rawStringIndex >= 0 && rawStringIndex < strings.length) {
    return strings[rawStringIndex];
  }

  switch (type) {
    case 0x00: // TYPE_NULL
      return '';
    case 0x01: // TYPE_REFERENCE
      return `@0x${(data >>> 0).toString(16).padStart(8, '0')}`;
    case 0x02: // TYPE_ATTRIBUTE
      return `?0x${(data >>> 0).toString(16).padStart(8, '0')}`;
    case 0x03: // TYPE_STRING
      return data >= 0 && data < strings.length ? strings[data] : '';
    case 0x04: {
      // TYPE_FLOAT
      const buf = new ArrayBuffer(4);
      const dv = new DataView(buf);
      dv.setUint32(0, data >>> 0, true);
      return String(Number(dv.getFloat32(0, true).toPrecision(6)));
    }
    case 0x05: {
      // TYPE_DIMENSION
      const units = ['px', 'dp', 'sp', 'pt', 'in', 'mm'];
      const unit = units[data & 0xf] || 'px';
      const mantissa = (data >> 8) / 256;
      return `${mantissa}${unit}`;
    }
    case 0x06: {
      // TYPE_FRACTION
      const unit = (data & 0xf) === 1 ? '%p' : '%';
      return `${((data >> 8) / 256) * 100}${unit}`;
    }
    case 0x10: // TYPE_INT_DEC
      return String(data | 0);
    case 0x11: // TYPE_INT_HEX
      return `0x${(data >>> 0).toString(16)}`;
    case 0x12: // TYPE_INT_BOOLEAN
      return data !== 0 ? 'true' : 'false';
    case 0x1c:
    case 0x1d:
    case 0x1e:
    case 0x1f:
      return `#${(data >>> 0).toString(16).padStart(8, '0')}`;
    default:
      return `0x${(data >>> 0).toString(16)}`;
  }
}

export function decodeAndroidBinaryXml(bytes: Uint8Array): {
  xml: string;
  warning?: string;
} {
  if (!isBinaryXmlBuffer(bytes)) {
    const plain = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    return { xml: plain };
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const fileSize = Math.min(bytes.byteLength, view.getUint32(4, true) || bytes.byteLength);
  const headerSize = view.getUint16(2, true) || 8;

  let pos = headerSize;
  let strings: string[] = [];
  let resourceMap: number[] = [];
  const nsPrefixByUri = new Map<string, string>();
  const pendingNsDecls: Array<{ prefix: string; uri: string }> = [];
  const lines: string[] = ['<?xml version="1.0" encoding="utf-8"?>'];
  const openTagStack: string[] = [];
  let printedRootNs = false;

  const getStr = (idx: number): string =>
    idx >= 0 && idx < strings.length ? strings[idx] : '';

  try {
    while (pos + 8 <= fileSize) {
      const chunkType = view.getUint16(pos, true);
      const chunkHeaderSize = view.getUint16(pos + 2, true);
      const chunkSize = view.getUint32(pos + 4, true);

      if (chunkSize < 8 || pos + chunkSize > fileSize + 4) {
        break;
      }

      if (chunkType === 0x0001) {
        // RES_STRING_POOL_TYPE
        strings = readAxmlStringPool(bytes, view, pos, chunkSize);
      } else if (chunkType === 0x0180) {
        // RES_XML_RESOURCE_MAP_TYPE
        const count = Math.floor((chunkSize - chunkHeaderSize) / 4);
        resourceMap = [];
        for (let i = 0; i < count; i++) {
          const offset = pos + chunkHeaderSize + i * 4;
          if (offset + 4 <= fileSize) {
            resourceMap.push(view.getUint32(offset, true));
          }
        }
      } else if (chunkType === 0x0100) {
        // START_NAMESPACE
        if (pos + 24 <= fileSize) {
          const prefix = getStr(view.getInt32(pos + 16, true));
          const uri = getStr(view.getInt32(pos + 20, true));
          if (uri) {
            nsPrefixByUri.set(uri, prefix || 'android');
            pendingNsDecls.push({ prefix: prefix || 'android', uri });
          }
        }
      } else if (chunkType === 0x0101) {
        // END_NAMESPACE
        if (pos + 24 <= fileSize) {
          const uri = getStr(view.getInt32(pos + 20, true));
          if (uri) nsPrefixByUri.delete(uri);
        }
      } else if (chunkType === 0x0102) {
        // START_ELEMENT
        if (pos + 36 <= fileSize) {
          const nsUri = getStr(view.getInt32(pos + 16, true));
          const name = getStr(view.getInt32(pos + 20, true)) || 'node';
          const attrStart = view.getUint16(pos + 24, true);
          const attrSize = view.getUint16(pos + 26, true) || 20;
          const attrCount = view.getUint16(pos + 28, true);

          const prefix = nsUri ? nsPrefixByUri.get(nsUri) : undefined;
          const tagName = prefix ? `${prefix}:${name}` : name;
          const indent = '  '.repeat(openTagStack.length);

          const attrParts: string[] = [];
          if (!printedRootNs && pendingNsDecls.length > 0) {
            for (const decl of pendingNsDecls) {
              attrParts.push(`xmlns:${decl.prefix}="${escapeXmlAttr(decl.uri)}"`);
            }
            printedRootNs = true;
          } else if (!printedRootNs && name === 'manifest') {
            attrParts.push('xmlns:android="http://schemas.android.com/apk/res/android"');
            printedRootNs = true;
          }

          const attrsBase = pos + 16 + attrStart;
          for (let i = 0; i < attrCount; i++) {
            const aPos = attrsBase + i * attrSize;
            if (aPos + 20 > pos + chunkSize) break;
            const aNsIdx = view.getInt32(aPos, true);
            const aNameIdx = view.getInt32(aPos + 4, true);
            const aRawValIdx = view.getInt32(aPos + 8, true);
            const aValType = bytes[aPos + 15];
            const aValData = view.getInt32(aPos + 16, true);

            const aNsUri = getStr(aNsIdx);
            let aName = getStr(aNameIdx);
            if (!aName && aNameIdx >= 0 && aNameIdx < resourceMap.length) {
              aName = ANDROID_ATTR_ID_FALLBACK[resourceMap[aNameIdx]] || `attr_${aNameIdx}`;
            }
            if (!aName) continue;

            let aPrefix = aNsUri ? nsPrefixByUri.get(aNsUri) : undefined;
            if (!aPrefix && aNsUri.includes('schemas.android.com/apk/res/android')) {
              aPrefix = 'android';
            }
            const fullAttrName = aPrefix ? `${aPrefix}:${aName}` : aName;
            const attrVal = formatAxmlTypedValue(aValType, aValData, aRawValIdx, strings);
            attrParts.push(`${fullAttrName}="${escapeXmlAttr(attrVal)}"`);
          }

          if (attrParts.length === 0) {
            lines.push(`${indent}<${tagName}>`);
          } else if (attrParts.length <= 2 && attrParts.join(' ').length < 76) {
            lines.push(`${indent}<${tagName} ${attrParts.join(' ')}>`);
          } else {
            lines.push(`${indent}<${tagName}`);
            for (let idx = 0; idx < attrParts.length; idx++) {
              const suffix = idx === attrParts.length - 1 ? '>' : '';
              lines.push(`${indent}  ${attrParts[idx]}${suffix}`);
            }
          }

          openTagStack.push(tagName);
        }
      } else if (chunkType === 0x0103) {
        // END_ELEMENT
        const popped = openTagStack.pop();
        const nsUri = pos + 24 <= fileSize ? getStr(view.getInt32(pos + 16, true)) : '';
        const rawName = pos + 24 <= fileSize ? getStr(view.getInt32(pos + 20, true)) : '';
        const prefix = nsUri ? nsPrefixByUri.get(nsUri) : undefined;
        const tagName = popped || (prefix ? `${prefix}:${rawName}` : rawName);
        if (tagName) {
          const indent = '  '.repeat(openTagStack.length);
          const lastIdx = lines.length - 1;
          if (
            lastIdx >= 0 &&
            lines[lastIdx].trimStart().startsWith(`<${tagName}`) &&
            lines[lastIdx].endsWith('>') &&
            !lines[lastIdx].endsWith('/>')
          ) {
            lines[lastIdx] = `${lines[lastIdx].slice(0, -1)} />`;
          } else {
            lines.push(`${indent}</${tagName}>`);
          }
        }
      } else if (chunkType === 0x0104) {
        // CDATA / TEXT
        if (pos + 20 <= fileSize) {
          const text = getStr(view.getInt32(pos + 16, true)).trim();
          if (text) {
            const indent = '  '.repeat(openTagStack.length);
            lines.push(`${indent}${escapeXmlText(text)}`);
          }
        }
      }

      pos += chunkSize;
    }
  } catch (err) {
    return {
      xml: lines.join('\n'),
      warning: err instanceof Error ? err.message : 'Partial binary XML decode.',
    };
  }

  return { xml: lines.join('\n') };
}

function extractAttrFromTag(tagText: string, attrName: string): string {
  const escaped = attrName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = tagText.match(new RegExp(`\\b${escaped}="([^"]*)"`, 'i'));
  return match ? match[1] : '';
}

function parseManifestSummary(decodedXml: string, warning?: string): ApkManifestInfo {
  const info: ApkManifestInfo = {
    packageName: '',
    versionName: '',
    versionCode: '',
    minSdkVersion: '',
    targetSdkVersion: '',
    compileSdkVersion: '',
    appLabel: '',
    iconRef: '',
    debuggable: null,
    allowBackup: null,
    usesCleartextTraffic: null,
    permissions: [],
    activities: [],
    services: [],
    receivers: [],
    providers: [],
    decodedXml,
    decodeWarning: warning,
  };

  const manifestMatch = decodedXml.match(/<manifest\b[\s\S]*?>/i);
  if (manifestMatch) {
    const tag = manifestMatch[0];
    info.packageName = extractAttrFromTag(tag, 'package');
    info.versionName = extractAttrFromTag(tag, 'android:versionName');
    info.versionCode = extractAttrFromTag(tag, 'android:versionCode');
    info.compileSdkVersion = extractAttrFromTag(tag, 'android:compileSdkVersion');
  }

  const sdkMatch = decodedXml.match(/<uses-sdk\b[\s\S]*?>/i);
  if (sdkMatch) {
    const tag = sdkMatch[0];
    info.minSdkVersion = extractAttrFromTag(tag, 'android:minSdkVersion');
    info.targetSdkVersion = extractAttrFromTag(tag, 'android:targetSdkVersion');
  }

  const appMatch = decodedXml.match(/<application\b[\s\S]*?>/i);
  if (appMatch) {
    const tag = appMatch[0];
    info.appLabel = extractAttrFromTag(tag, 'android:label');
    info.iconRef =
      extractAttrFromTag(tag, 'android:icon') || extractAttrFromTag(tag, 'android:roundIcon');
    const dbg = extractAttrFromTag(tag, 'android:debuggable');
    if (dbg === 'true' || dbg === 'false') info.debuggable = dbg === 'true';
    const bkp = extractAttrFromTag(tag, 'android:allowBackup');
    if (bkp === 'true' || bkp === 'false') info.allowBackup = bkp === 'true';
    const clr = extractAttrFromTag(tag, 'android:usesCleartextTraffic');
    if (clr === 'true' || clr === 'false') info.usesCleartextTraffic = clr === 'true';
  }

  const permSet = new Set<string>();
  const permMatches = decodedXml.matchAll(/<uses-permission(?:-sdk-23)?\b[\s\S]*?>/gi);
  for (const m of permMatches) {
    const n = extractAttrFromTag(m[0], 'android:name');
    if (n) permSet.add(n);
  }
  info.permissions = Array.from(permSet);

  const collectComp = (tagName: string): string[] => {
    const set = new Set<string>();
    const re = new RegExp(`<${tagName}\\b[\\s\\S]*?>`, 'gi');
    for (const m of decodedXml.matchAll(re)) {
      const n = extractAttrFromTag(m[0], 'android:name');
      if (n) set.add(n);
    }
    return Array.from(set);
  };

  info.activities = collectComp('activity');
  info.services = collectComp('service');
  info.receivers = collectComp('receiver');
  info.providers = collectComp('provider');

  return info;
}

function parseDexHeader(path: string, bytes: Uint8Array): ApkDexSummary | null {
  if (bytes.byteLength < 112) return null;
  if (bytes[0] !== 0x64 || bytes[1] !== 0x65 || bytes[2] !== 0x78 || bytes[3] !== 0x0a) {
    return null;
  }
  const version = String.fromCharCode(bytes[4], bytes[5], bytes[6]);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    path,
    version: `DEX ${version}`,
    fileSize: view.getUint32(32, true) || bytes.byteLength,
    stringCount: view.getUint32(56, true),
    typeCount: view.getUint32(64, true),
    methodCount: view.getUint32(88, true),
    classCount: view.getUint32(96, true),
  };
}

function classifyApkEntry(path: string): {
  category: ApkFileCategory;
  extension: string;
  isTextEditable: boolean;
  isImage: boolean;
} {
  const lower = path.toLowerCase();
  const ext = lower.includes('.') ? lower.split('.').pop() || '' : '';
  const isImage = IMAGE_EXTENSIONS.has(ext);
  const isXml = ext === 'xml';
  const isTextEditable =
    !isImage &&
    (TEXT_EXTENSIONS.has(ext) ||
      lower.startsWith('assets/public/') ||
      lower.startsWith('assets/www/')) &&
    !lower.endsWith('.dex') &&
    !lower.endsWith('.so') &&
    !lower.endsWith('.arsc');

  if (lower === 'androidmanifest.xml') {
    return { category: 'manifest', extension: ext, isTextEditable: false, isImage: false };
  }
  if (lower.startsWith('meta-inf/')) {
    return { category: 'signature', extension: ext, isTextEditable: ext === 'mf' || ext === 'sf', isImage: false };
  }
  if (lower.endsWith('.dex')) {
    return { category: 'dex', extension: ext, isTextEditable: false, isImage: false };
  }
  if (lower.startsWith('lib/') && lower.endsWith('.so')) {
    return { category: 'native', extension: ext, isTextEditable: false, isImage: false };
  }
  if (isImage) {
    return { category: 'image', extension: ext, isTextEditable: false, isImage: true };
  }
  if (
    lower.startsWith('assets/public/') ||
    lower.startsWith('assets/www/') ||
    ext === 'html' ||
    ext === 'htm' ||
    ext === 'css' ||
    ext === 'js'
  ) {
    return { category: 'web', extension: ext, isTextEditable: true, isImage: false };
  }
  if (isXml) {
    return { category: 'xml', extension: ext, isTextEditable: false, isImage: false };
  }
  if (
    ext === 'json' ||
    ext === 'properties' ||
    ext === 'pro' ||
    ext === 'yaml' ||
    ext === 'yml' ||
    lower === 'resources.arsc'
  ) {
    return { category: 'config', extension: ext, isTextEditable: ext !== 'arsc', isImage: false };
  }
  return { category: 'other', extension: ext, isTextEditable, isImage };
}

function mimeFromImageExtension(ext: string): string {
  switch (ext) {
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'webp':
      return 'image/webp';
    case 'gif':
      return 'image/gif';
    case 'svg':
      return 'image/svg+xml';
    default:
      return 'image/png';
  }
}

export async function parseApkFile(file: File | Blob, fileName: string): Promise<ParsedApkBundle> {
  const arrayBuffer = await file.arrayBuffer();
  const fileSize = arrayBuffer.byteLength;
  const zip = await JSZip.loadAsync(arrayBuffer);

  const entries: ApkFileEntry[] = [];
  let totalUncompressedBytes = 0;

  for (const [rawPath, zipObj] of Object.entries(zip.files)) {
    if (zipObj.dir) continue;
    const safePath = sanitizeZipPath(rawPath);
    if (!safePath) continue;
    const name = safePath.split('/').pop() || safePath;
    const internal = zipObj as unknown as {
      _data?: { compressedSize?: number; uncompressedSize?: number };
    };
    const compressedSize = Number(internal._data?.compressedSize ?? 0);
    const uncompressedSize = Number(internal._data?.uncompressedSize ?? 0);
    totalUncompressedBytes += uncompressedSize;

    const { category, extension, isTextEditable, isImage } = classifyApkEntry(safePath);
    entries.push({
      path: safePath,
      name,
      compressedSize,
      uncompressedSize,
      category,
      isTextEditable,
      isImage,
      isBinaryXml: extension === 'xml',
      extension,
    });
  }

  entries.sort((a, b) => a.path.localeCompare(b.path));

  // Parse AndroidManifest.xml
  let manifest: ApkManifestInfo = {
    packageName: '',
    versionName: '',
    versionCode: '',
    minSdkVersion: '',
    targetSdkVersion: '',
    compileSdkVersion: '',
    appLabel: '',
    iconRef: '',
    debuggable: null,
    allowBackup: null,
    usesCleartextTraffic: null,
    permissions: [],
    activities: [],
    services: [],
    receivers: [],
    providers: [],
    decodedXml: '',
    decodeWarning: 'AndroidManifest.xml was not found inside this package.',
  };

  const manifestEntry = zip.file('AndroidManifest.xml');
  if (manifestEntry) {
    const manifestBytes = await manifestEntry.async('uint8array');
    const decoded = decodeAndroidBinaryXml(manifestBytes);
    manifest = parseManifestSummary(decoded.xml, decoded.warning);
  }

  // Detect WebView / Capacitor root & config
  const webIndexCandidates = [
    'assets/public/index.html',
    'assets/www/index.html',
    'assets/index.html',
  ];
  const webIndexPath = webIndexCandidates.find((p) => Boolean(zip.file(p))) || null;
  const webRootDir = webIndexPath ? webIndexPath.slice(0, webIndexPath.lastIndexOf('/')) : null;

  const capacitorConfigPath = zip.file('assets/capacitor.config.json')
    ? 'assets/capacitor.config.json'
    : zip.file('assets/public/capacitor.config.json')
    ? 'assets/public/capacitor.config.json'
    : null;
  let capacitorConfigJson: Record<string, unknown> | null = null;
  if (capacitorConfigPath) {
    try {
      const rawCfg = await zip.file(capacitorConfigPath)!.async('string');
      capacitorConfigJson = JSON.parse(rawCfg) as Record<string, unknown>;
    } catch {
      capacitorConfigJson = null;
    }
  }

  // Better fallback app label from Capacitor config or web index <title>
  if ((!manifest.appLabel || manifest.appLabel.startsWith('@0x')) && capacitorConfigJson?.appName) {
    manifest.appLabel = String(capacitorConfigJson.appName);
  }
  if ((!manifest.appLabel || manifest.appLabel.startsWith('@0x')) && webIndexPath) {
    try {
      const html = await zip.file(webIndexPath)!.async('string');
      const titleMatch = html.match(/<title[^>]*>([^<]{1,80})<\/title>/i);
      if (titleMatch?.[1]?.trim()) {
        manifest.appLabel = titleMatch[1].trim();
      }
    } catch {
      // ignore
    }
  }

  // Extract launcher icon preview
  const iconCandidates = entries
    .filter(
      (e) =>
        e.isImage &&
        /(ic_launcher|app_icon|icon|logo)/i.test(e.name) &&
        !/(foreground|background|monochrome)/i.test(e.name)
    )
    .sort((a, b) => {
      const rank = (p: string) =>
        p.includes('xxxhdpi')
          ? 6
          : p.includes('xxhdpi')
          ? 5
          : p.includes('xhdpi')
          ? 4
          : p.includes('hdpi')
          ? 3
          : p.includes('mdpi')
          ? 2
          : 1;
      return rank(b.path) - rank(a.path) || b.uncompressedSize - a.uncompressedSize;
    });

  const fallbackPng =
    iconCandidates[0] ||
    entries.find((e) => e.isImage && e.path.startsWith('res/mipmap')) ||
    entries.find((e) => e.isImage) ||
    null;

  let appIconPath: string | null = null;
  let appIconDataUrl: string | null = null;
  if (fallbackPng) {
    const iconZipObj = zip.file(fallbackPng.path);
    if (iconZipObj) {
      try {
        const b64 = await iconZipObj.async('base64');
        appIconPath = fallbackPng.path;
        appIconDataUrl = `data:${mimeFromImageExtension(fallbackPng.extension)};base64,${b64}`;
      } catch {
        // ignore unreadable icon
      }
    }
  }

  // Parse DEX headers
  const dexFiles: ApkDexSummary[] = [];
  for (const entry of entries.filter((e) => e.category === 'dex').slice(0, 12)) {
    const obj = zip.file(entry.path);
    if (!obj) continue;
    try {
      const bytes = await obj.async('uint8array');
      const parsedDex = parseDexHeader(entry.path, bytes);
      if (parsedDex) dexFiles.push(parsedDex);
    } catch {
      // skip
    }
  }

  // Native ABIs
  const abiSet = new Set<string>();
  for (const entry of entries) {
    if (entry.path.startsWith('lib/')) {
      const parts = entry.path.split('/');
      if (parts[1]) abiSet.add(parts[1]);
    }
  }
  const nativeAbis = Array.from(abiSet).sort();

  // Signature files
  const signatureFiles = entries
    .filter((e) => e.category === 'signature')
    .map((e) => e.path);

  // Detect Framework
  let framework: ParsedApkBundle['framework'] = 'Native Android';
  if (capacitorConfigPath || entries.some((e) => e.path.includes('capacitor'))) {
    framework = 'Capacitor / Ionic';
  } else if (entries.some((e) => e.path.includes('cordova.js') || e.path.startsWith('assets/www/'))) {
    framework = 'Cordova';
  } else if (entries.some((e) => e.path.includes('libflutter.so') || e.path.startsWith('assets/flutter_assets/'))) {
    framework = 'Flutter';
  } else if (entries.some((e) => e.path.includes('index.android.bundle') || e.path.includes('libreactnative'))) {
    framework = 'React Native';
  } else if (entries.some((e) => e.path.includes('libunity.so'))) {
    framework = 'Unity';
  }

  // Detect APK Signing Scheme v2/v3 magic string inside raw trailing tail
  const tailSlice = new Uint8Array(arrayBuffer, Math.max(0, fileSize - Math.min(fileSize, 65536)));
  const tailAscii = new TextDecoder('latin1').decode(tailSlice);
  const hasV2OrV3BlockHint = tailAscii.includes('APK Sig Block 42');

  const summaryLines = [
    `APK File: ${fileName} (${formatBytes(fileSize)})`,
    `App Name: ${manifest.appLabel || '(unknown)'}`,
    `Package ID: ${manifest.packageName || '(unknown)'}`,
    `Version: ${manifest.versionName || '?'} (code ${manifest.versionCode || '?'})`,
    `SDK: minSdk=${manifest.minSdkVersion || '?'}, targetSdk=${manifest.targetSdkVersion || '?'}`,
    `Framework: ${framework}${webRootDir ? ` (Web assets in ${webRootDir})` : ''}`,
    `ABIs: ${nativeAbis.length > 0 ? nativeAbis.join(', ') : 'Architecture-independent (No .so libs)'}`,
    `DEX Files: ${dexFiles.length} (${dexFiles.reduce((s, d) => s + d.classCount, 0).toLocaleString()} classes)`,
    `Total Archive Entries: ${entries.length}`,
    `Permissions (${manifest.permissions.length}): ${manifest.permissions.slice(0, 18).join(', ') || 'None'}`,
    '',
    'Decoded AndroidManifest.xml (excerpt):',
    manifest.decodedXml.slice(0, 4000),
  ];

  return {
    fileName,
    fileSize,
    parsedAt: Date.now(),
    framework,
    webRootDir,
    webIndexPath,
    capacitorConfigPath,
    capacitorConfigJson,
    appIconPath,
    appIconDataUrl,
    manifest,
    dexFiles,
    nativeAbis,
    signatureFiles,
    hasV2OrV3BlockHint,
    entries,
    totalUncompressedBytes,
    summaryText: summaryLines.join('\n'),
    zip,
  };
}

export async function readApkEntryContent(
  bundle: ParsedApkBundle,
  entry: ApkFileEntry,
  editedTextFiles: Record<string, string>,
  editedBinaryFiles: Record<string, Uint8Array>
): Promise<{
  text?: string;
  imageDataUrl?: string;
  isDecodedBinaryXml?: boolean;
  warning?: string;
}> {
  if (editedTextFiles[entry.path] !== undefined) {
    return { text: editedTextFiles[entry.path] };
  }

  if (editedBinaryFiles[entry.path] !== undefined) {
    if (entry.isImage) {
      const b64 = uint8ToBase64(editedBinaryFiles[entry.path]);
      return {
        imageDataUrl: `data:${mimeFromImageExtension(entry.extension)};base64,${b64}`,
      };
    }
  }

  const zipObj = bundle.zip.file(entry.path);
  if (!zipObj) {
    return { warning: 'File entry is not present in the archive.' };
  }

  if (entry.isImage) {
    const b64 = await zipObj.async('base64');
    return {
      imageDataUrl: `data:${mimeFromImageExtension(entry.extension)};base64,${b64}`,
    };
  }

  if (entry.isBinaryXml) {
    const bytes = await zipObj.async('uint8array');
    const decoded = decodeAndroidBinaryXml(bytes);
    return {
      text: decoded.xml,
      isDecodedBinaryXml: isBinaryXmlBuffer(bytes),
      warning: decoded.warning,
    };
  }

  if (entry.isTextEditable) {
    const text = await zipObj.async('string');
    return { text };
  }

  return {
    warning: `Binary file (${formatBytes(entry.uncompressedSize)}). You can replace or export this file directly.`,
  };
}

export function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const sub = bytes.subarray(i, i + chunk);
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

export async function buildWebAppPreviewHtml(
  bundle: ParsedApkBundle,
  editedTextFiles: Record<string, string>
): Promise<string | null> {
  if (!bundle.webIndexPath || !bundle.webRootDir) return null;
  const indexObj = bundle.zip.file(bundle.webIndexPath);
  if (!indexObj) return null;

  let html =
    editedTextFiles[bundle.webIndexPath] !== undefined
      ? editedTextFiles[bundle.webIndexPath]
      : await indexObj.async('string');

  // Inline local <link rel="stylesheet" href="..."> and <script src="..."> inside webRootDir
  const rootPrefix = `${bundle.webRootDir}/`;

  const resolveRelative = (ref: string): string | null => {
    const clean = ref.split('?')[0].split('#')[0].replace(/^\.\//, '').replace(/^\//, '');
    const candidate = clean.startsWith(rootPrefix) ? clean : `${rootPrefix}${clean}`;
    return sanitizeZipPath(candidate);
  };

  // Replace stylesheet links
  const cssMatches = Array.from(
    html.matchAll(/<link\b[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+)["'][^>]*>/gi)
  );
  for (const m of cssMatches) {
    const targetPath = resolveRelative(m[1]);
    if (!targetPath) continue;
    const content =
      editedTextFiles[targetPath] !== undefined
        ? editedTextFiles[targetPath]
        : (await bundle.zip.file(targetPath)?.async('string')) || null;
    if (content !== null) {
      html = html.replace(m[0], `<style>\n${content}\n</style>`);
    }
  }

  // Replace relative <script src="..."> tags (only small/medium local bundles <= 1.2 MB)
  const scriptMatches = Array.from(
    html.matchAll(/<script\b[^>]*src=["']([^"']+)["'][^>]*>\s*<\/script>/gi)
  );
  for (const m of scriptMatches) {
    const src = m[1];
    if (/^(https?:)?\/\//i.test(src)) continue;
    const targetPath = resolveRelative(src);
    if (!targetPath) continue;
    const zipFile = bundle.zip.file(targetPath);
    const content =
      editedTextFiles[targetPath] !== undefined
        ? editedTextFiles[targetPath]
        : zipFile
        ? await zipFile.async('string')
        : null;
    if (content !== null && content.length <= 1_200_000) {
      const safeScript = content.replace(/<\/script>/gi, '<\\/script>');
      html = html.replace(m[0], `<script>\n${safeScript}\n</script>`);
    }
  }

  return html;
}

export async function resizeImageFileToPngBytes(
  file: File,
  targetWidth: number,
  targetHeight: number
): Promise<Uint8Array> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid image file.'));
    el.src = dataUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/png', 0.95)
  );
  if (!blob) throw new Error('Failed to encode PNG.');
  return new Uint8Array(await blob.arrayBuffer());
}

export async function getImageDimensionsFromBytes(
  bytes: Uint8Array,
  ext: string
): Promise<{ width: number; height: number } | null> {
  try {
    const url = `data:${mimeFromImageExtension(ext)};base64,${uint8ToBase64(bytes)}`;
    const dims = await new Promise<{ width: number; height: number }>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
      img.onerror = () => reject(new Error('load failed'));
      img.src = url;
    });
    return dims;
  } catch {
    return null;
  }
}

export async function repackApkToBlob(
  bundle: ParsedApkBundle,
  options: {
    editedTextFiles: Record<string, string>;
    editedBinaryFiles: Record<string, Uint8Array>;
    deletedPaths: Set<string>;
    stripOldSignature: boolean;
  }
): Promise<Blob> {
  const outZip = new JSZip();
  const writtenPaths = new Set<string>();

  for (const entry of bundle.entries) {
    if (options.deletedPaths.has(entry.path)) continue;
    if (options.stripOldSignature && entry.path.toUpperCase().startsWith('META-INF/')) {
      continue;
    }

    const isUncompressedAndroidAsset =
      entry.path === 'resources.arsc' ||
      /\.(png|jpg|jpeg|webp|gif|mp3|ogg|wav|mp4|ttf|otf|woff2)$/i.test(entry.path);
    const compression = isUncompressedAndroidAsset ? 'STORE' : 'DEFLATE';

    if (options.editedTextFiles[entry.path] !== undefined) {
      outZip.file(entry.path, options.editedTextFiles[entry.path], { compression });
      writtenPaths.add(entry.path);
    } else if (options.editedBinaryFiles[entry.path] !== undefined) {
      outZip.file(entry.path, options.editedBinaryFiles[entry.path], { compression });
      writtenPaths.add(entry.path);
    } else {
      const orig = bundle.zip.file(entry.path);
      if (orig) {
        const bytes = await orig.async('uint8array');
        outZip.file(entry.path, bytes, { compression });
        writtenPaths.add(entry.path);
      }
    }
  }

  for (const [path, text] of Object.entries(options.editedTextFiles)) {
    if (!writtenPaths.has(path) && !options.deletedPaths.has(path)) {
      const safe = sanitizeZipPath(path);
      if (safe) {
        outZip.file(safe, text, { compression: 'DEFLATE' });
        writtenPaths.add(safe);
      }
    }
  }

  for (const [path, bytes] of Object.entries(options.editedBinaryFiles)) {
    if (!writtenPaths.has(path) && !options.deletedPaths.has(path)) {
      const safe = sanitizeZipPath(path);
      if (safe) {
        outZip.file(safe, bytes, { compression: 'STORE' });
        writtenPaths.add(safe);
      }
    }
  }

  return outZip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.android.package-archive',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}
