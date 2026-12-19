export interface GithubUser {
  login: string;
  avatarUrl: string;
  name: string;
}

export interface GithubRepoSummary {
  id: number;
  name: string;
  fullName: string;
  owner: string;
  private: boolean;
  defaultBranch: string;
  htmlUrl: string;
}

export interface GithubRepoFile {
  path: string;
  content?: string;
  contentBase64?: string;
}

export interface GithubWorkflowRunSummary {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  htmlUrl: string;
  createdAt: string;
}

const GITHUB_API = 'https://api.github.com';
const SAFE_SEGMENT_RE = /^[a-zA-Z0-9._-]+$/;

function assertSafeSegment(value: string, label: string): string {
  const trimmed = value.trim();
  if (!trimmed || !SAFE_SEGMENT_RE.test(trimmed) || trimmed === '.' || trimmed === '..') {
    throw new Error(`Invalid ${label}. Use letters, numbers, hyphens, dots, or underscores.`);
  }
  return trimmed;
}

function assertSafeRepoPath(filePath: string): string {
  const clean = filePath.replace(/^\/+/, '').trim();
  if (!clean || clean.includes('..') || clean.includes('\\')) {
    throw new Error(`Invalid file path: ${filePath}`);
  }
  return clean;
}

function encodeUtf8Base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function githubHeaders(token: string): HeadersInit {
  const clean = token.trim();
  if (!clean) {
    throw new Error('GitHub token is required.');
  }
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${clean}`,
    'X-GitHub-Api-Version': '2022-11-28',
    'Content-Type': 'application/json',
  };
}

async function parseGithubError(res: Response, fallback: string): Promise<string> {
  let apiMessage = '';
  try {
    const data = (await res.json()) as { message?: string };
    if (data?.message) apiMessage = data.message;
  } catch {
    // ignore JSON parse errors
  }

  if (res.status === 401) {
    return 'GitHub token rejected or expired (401). Update your token in Settings → GitHub Push Token.';
  }
  if (res.status === 403) {
    return `Permission denied by GitHub (403${apiMessage ? `: ${apiMessage}` : ''}). Make sure your token has "repo" and "workflow" scopes (or Contents + Workflows Read & Write).`;
  }
  if (res.status === 404) {
    return `Repository or workflow not found (404). Check the repo name and ensure your token has "repo" and "workflow" permissions enabled.`;
  }
  return apiMessage ? `${apiMessage} (${res.status})` : `${fallback} (${res.status})`;
}

export async function verifyGithubToken(token: string): Promise<GithubUser> {
  const res = await fetch(`${GITHUB_API}/user`, {
    method: 'GET',
    headers: githubHeaders(token),
  });
  if (!res.ok) {
    throw new Error(await parseGithubError(res, 'GitHub authentication failed'));
  }
  const data = (await res.json()) as {
    login?: string;
    avatar_url?: string;
    name?: string;
  };
  return {
    login: data.login || 'github-user',
    avatarUrl: data.avatar_url || '',
    name: data.name || data.login || 'GitHub User',
  };
}

export async function listGithubRepos(token: string): Promise<GithubRepoSummary[]> {
  const res = await fetch(
    `${GITHUB_API}/user/repos?sort=updated&per_page=30&affiliation=owner,collaborator`,
    {
      method: 'GET',
      headers: githubHeaders(token),
    }
  );
  if (!res.ok) {
    throw new Error(await parseGithubError(res, 'Could not load repositories'));
  }
  const rows = (await res.json()) as Array<{
    id: number;
    name: string;
    full_name: string;
    owner?: { login?: string };
    private?: boolean;
    default_branch?: string;
    html_url?: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    fullName: r.full_name,
    owner: r.owner?.login || r.full_name.split('/')[0] || '',
    private: Boolean(r.private),
    defaultBranch: r.default_branch || 'main',
    htmlUrl: r.html_url || `https://github.com/${r.full_name}`,
  }));
}

export async function createGithubRepo(
  token: string,
  name: string,
  isPrivate: boolean,
  description?: string
): Promise<GithubRepoSummary> {
  const safeName = assertSafeSegment(name, 'repository name');
  const res = await fetch(`${GITHUB_API}/user/repos`, {
    method: 'POST',
    headers: githubHeaders(token),
    body: JSON.stringify({
      name: safeName,
      private: isPrivate,
      auto_init: true,
      description: (description || 'Built with ArevirVan AI App Builder').slice(0, 220),
    }),
  });
  if (!res.ok) {
    throw new Error(await parseGithubError(res, 'Could not create repository'));
  }
  const r = (await res.json()) as {
    id: number;
    name: string;
    full_name: string;
    owner?: { login?: string };
    private?: boolean;
    default_branch?: string;
    html_url?: string;
  };
  return {
    id: r.id,
    name: r.name,
    fullName: r.full_name,
    owner: r.owner?.login || r.full_name.split('/')[0] || '',
    private: Boolean(r.private),
    defaultBranch: r.default_branch || 'main',
    htmlUrl: r.html_url || `https://github.com/${r.full_name}`,
  };
}

export async function pushFilesToGithubRepo(params: {
  token: string;
  owner: string;
  repo: string;
  branch?: string;
  commitMessage: string;
  files: GithubRepoFile[];
  onProgress?: (status: string) => void;
}): Promise<{ repoUrl: string; actionsUrl: string; pushedCount: number }> {
  const owner = assertSafeSegment(params.owner, 'GitHub username');
  const repo = assertSafeSegment(params.repo, 'repository name');
  const branch = (params.branch || 'main').trim() || 'main';
  const headers = githubHeaders(params.token);

  let pushedCount = 0;

  for (const file of params.files) {
    const safePath = assertSafeRepoPath(file.path);
    params.onProgress?.(`Uploading ${safePath}...`);

    const encodedPath = safePath.split('/').map(encodeURIComponent).join('/');
    const url = `${GITHUB_API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
      repo
    )}/contents/${encodedPath}`;

    let existingSha: string | undefined;
    const checkRes = await fetch(`${url}?ref=${encodeURIComponent(branch)}`, {
      method: 'GET',
      headers,
    });
    if (checkRes.ok) {
      const existingData = (await checkRes.json()) as { sha?: string };
      existingSha = existingData.sha;
    }

    const encodedContent =
      file.contentBase64 !== undefined
        ? file.contentBase64
        : encodeUtf8Base64(file.content || '');

    const putRes = await fetch(url, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        message: params.commitMessage || `Update ${safePath} via ArevirVan AI`,
        content: encodedContent,
        branch,
        ...(existingSha ? { sha: existingSha } : {}),
      }),
    });

    if (!putRes.ok) {
      throw new Error(await parseGithubError(putRes, `Failed to upload ${safePath}`));
    }
    pushedCount += 1;
  }

  const repoUrl = `https://github.com/${owner}/${repo}`;
  return {
    repoUrl,
    actionsUrl: `${repoUrl}/actions`,
    pushedCount,
  };
}

export function buildProjectGithubFiles(
  projectName: string,
  htmlCode: string,
  includeApkWorkflow: boolean
): GithubRepoFile[] {
  const slug =
    projectName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'arevirvan-generated-app';

  const appId = `com.arevirvan.${slug.replace(/[^a-z0-9]/g, '').slice(0, 20) || 'app'}`;

  const files: GithubRepoFile[] = [
    {
      path: 'index.html',
      content: htmlCode,
    },
    {
      path: 'README.md',
      content: `# ${projectName}\n\nGenerated inside **ArevirVan AI App Builder**.\n\n- Open \`index.html\` in any browser for instant preview.\n${
        includeApkWorkflow
          ? '- Push to `main` to build a standalone Android APK automatically via **Actions → Build Standalone Android APK**.\n'
          : ''
      }`,
    },
  ];

  if (includeApkWorkflow) {
    files.push(
      {
        path: 'package.json',
        content: JSON.stringify(
          {
            name: slug,
            private: true,
            version: '1.0.0',
            type: 'module',
            dependencies: {
              '@capacitor/android': '^7.0.0',
              '@capacitor/cli': '^7.0.0',
              '@capacitor/core': '^7.0.0',
            },
          },
          null,
          2
        ),
      },
      {
        path: 'capacitor.config.ts',
        content: `import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: '${appId}',
  appName: '${projectName.replace(/'/g, '')}',
  webDir: 'www',
};

export default config;
`,
      },
      {
        path: '.github/workflows/build-apk.yml',
        content: `name: Build Standalone Android APK

on:
  push:
    branches: [ main, master ]
  workflow_dispatch:

jobs:
  build-apk:
    runs-on: ubuntu-latest

    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Set up Node.js
        uses: actions/setup-node@v4
        with:
          node-version: '22'

      - name: Set up Java 21
        uses: actions/setup-java@v5
        with:
          distribution: temurin
          java-version: '21'

      - name: Install dependencies & prepare www
        run: |
          npm install
          mkdir -p www
          cp index.html www/index.html

      - name: Add Capacitor Android & build APK
        run: |
          npx cap add android
          npx cap sync android
          cd android
          chmod +x gradlew
          ./gradlew assembleDebug

      - name: Upload APK artifact
        uses: actions/upload-artifact@v4
        with:
          name: ${slug}-debug-apk
          path: android/app/build/outputs/apk/debug/app-debug.apk
`,
      },
    );
  }

  return files;
}

export async function listGithubWorkflowRuns(
  token: string,
  owner: string,
  repo: string
): Promise<GithubWorkflowRunSummary[]> {
  const safeOwner = assertSafeSegment(owner, 'GitHub username');
  const safeRepo = assertSafeSegment(repo, 'repository name');
  const res = await fetch(
    `${GITHUB_API}/repos/${encodeURIComponent(safeOwner)}/${encodeURIComponent(
      safeRepo
    )}/actions/runs?per_page=5`,
    {
      method: 'GET',
      headers: githubHeaders(token),
    }
  );
  if (!res.ok) {
    throw new Error(await parseGithubError(res, 'Could not fetch GitHub Actions status'));
  }
  const data = (await res.json()) as {
    workflow_runs?: Array<{
      id: number;
      name?: string;
      status?: string;
      conclusion?: string | null;
      html_url?: string;
      created_at?: string;
    }>;
  };
  return (data.workflow_runs || []).map((run) => ({
    id: run.id,
    name: run.name || 'Workflow',
    status: run.status || 'unknown',
    conclusion: run.conclusion ?? null,
    htmlUrl: run.html_url || `https://github.com/${safeOwner}/${safeRepo}/actions`,
    createdAt: run.created_at || '',
  }));
}

export function buildApkSignGithubFiles(params: {
  appName: string;
  packageName?: string;
  unsignedApkBase64: string;
}): GithubRepoFile[] {
  const slug =
    params.appName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'tweaked-app';

  return [
    {
      path: 'apk/app-unsigned.apk',
      contentBase64: params.unsignedApkBase64,
    },
    {
      path: 'README.md',
      content: `# ${params.appName} — Signed APK Build\n\nPackage: \`${
        params.packageName || 'unknown'
      }\`\n\nGenerated via **ArevirVan AI APK Studio**.\n\nGitHub Actions automatically runs \`zipalign\` and \`apksigner\` on \`apk/app-unsigned.apk\` and publishes the signed, installable APK under **Actions → Sign & Align APK**.\n`,
    },
    {
      path: '.github/workflows/sign-and-align-apk.yml',
      content: `name: Sign & Align APK

on:
  push:
    branches: [ main, master ]
  workflow_dispatch:

jobs:
  sign-apk:
    runs-on: ubuntu-latest

    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Set up Java 21
        uses: actions/setup-java@v5
        with:
          distribution: temurin
          java-version: '21'

      - name: Locate Android Build Tools & Sign APK
        run: |
          set -e
          BUILD_TOOLS_DIR="$(ls -d "$ANDROID_HOME"/build-tools/* 2>/dev/null | sort -V | tail -n 1 || true)"
          if [ -z "$BUILD_TOOLS_DIR" ]; then
            echo "Installing Android build-tools 35.0.0..."
            yes | "$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" "build-tools;35.0.0" || true
            BUILD_TOOLS_DIR="$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -n 1)"
          fi
          echo "Using build tools: $BUILD_TOOLS_DIR"
          mkdir -p out
          "$BUILD_TOOLS_DIR/zipalign" -p -f 4 apk/app-unsigned.apk out/aligned.apk
          keytool -genkeypair -v -keystore out/signing.jks -alias arevirvan \
            -keyalg RSA -keysize 2048 -validity 10000 \
            -storepass android -keypass android \
            -dname "CN=ArevirVan, OU=APKStudio, O=App, L=Local, S=Local, C=US"
          "$BUILD_TOOLS_DIR/apksigner" sign \
            --ks out/signing.jks \
            --ks-key-alias arevirvan \
            --ks-pass pass:android \
            --key-pass pass:android \
            --out "out/${slug}-signed.apk" \
            out/aligned.apk
          "$BUILD_TOOLS_DIR/apksigner" verify "out/${slug}-signed.apk"

      - name: Upload Signed APK Artifact
        uses: actions/upload-artifact@v4
        with:
          name: ${slug}-signed-apk
          path: out/${slug}-signed.apk
`,
    },
  ];
}

export interface GithubAndroidBuildTweaks {
  targetSdkVersion?: number;
  minSdkVersion?: number;
  allowBackup?: boolean;
  usesCleartextTraffic?: boolean;
  debuggable?: boolean;
  permissionsToRemove?: string[];
  summaryNotes?: string[];
}

export function buildCapacitorRebuildGithubFiles(params: {
  appName: string;
  appId: string;
  webFiles: GithubRepoFile[];
  iconPngBase64?: string | null;
  androidTweaks?: GithubAndroidBuildTweaks | null;
}): GithubRepoFile[] {
  const safeName = params.appName.trim() || 'Tweaked APK App';
  const slug =
    safeName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'tweaked-capacitor-app';

  const safeAppId = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(
    params.appId.trim()
  )
    ? params.appId.trim()
    : `com.arevirvan.${slug.replace(/[^a-z0-9]/g, '').slice(0, 20) || 'app'}`;

  const tweaks = params.androidTweaks || null;
  const tweakNotesList =
    tweaks?.summaryNotes && tweaks.summaryNotes.length > 0
      ? `\n\n### Applied AI Improvements\n${tweaks.summaryNotes.map((n) => `- ${n}`).join('\n')}\n`
      : '';

  const files: GithubRepoFile[] = [
    ...params.webFiles,
    {
      path: 'README.md',
      content: `# ${safeName}\n\nRebuilt via **ArevirVan AI APK Studio**.\n\n- Package ID: \`${safeAppId}\`\n- Push triggers **Actions → Rebuild Capacitor Android APK** to output \`app-debug.apk\`.${tweakNotesList}`,
    },
    {
      path: 'package.json',
      content: JSON.stringify(
        {
          name: slug,
          private: true,
          version: '1.0.0',
          type: 'module',
          dependencies: {
            '@capacitor/android': '^7.0.0',
            '@capacitor/cli': '^7.0.0',
            '@capacitor/core': '^7.0.0',
          },
        },
        null,
        2
      ),
    },
    {
      path: 'capacitor.config.ts',
      content: `import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: '${safeAppId}',
  appName: '${safeName.replace(/'/g, '')}',
  webDir: 'www',
};

export default config;
`,
    },
  ];

  if (params.iconPngBase64) {
    files.push({
      path: 'res-custom/ic_launcher.png',
      contentBase64: params.iconPngBase64,
    });
  }

  const hasAndroidTweaks = Boolean(
    tweaks &&
      (tweaks.targetSdkVersion ||
        tweaks.minSdkVersion ||
        typeof tweaks.allowBackup === 'boolean' ||
        typeof tweaks.usesCleartextTraffic === 'boolean' ||
        typeof tweaks.debuggable === 'boolean' ||
        (tweaks.permissionsToRemove && tweaks.permissionsToRemove.length > 0))
  );

  if (hasAndroidTweaks && tweaks) {
    files.push({
      path: 'android-tweaks.json',
      content: JSON.stringify(
        {
          targetSdkVersion: tweaks.targetSdkVersion ?? null,
          minSdkVersion: tweaks.minSdkVersion ?? null,
          allowBackup: tweaks.allowBackup ?? null,
          usesCleartextTraffic: tweaks.usesCleartextTraffic ?? null,
          debuggable: tweaks.debuggable ?? null,
          permissionsToRemove: tweaks.permissionsToRemove ?? [],
          summaryNotes: tweaks.summaryNotes ?? [],
        },
        null,
        2
      ),
    });

    files.push({
      path: 'scripts/apply-android-tweaks.mjs',
      content: `import fs from 'node:fs';

if (!fs.existsSync('android-tweaks.json')) process.exit(0);
const tweaks = JSON.parse(fs.readFileSync('android-tweaks.json', 'utf8'));

const varsPath = 'android/variables.gradle';
if (fs.existsSync(varsPath)) {
  let vars = fs.readFileSync(varsPath, 'utf8');
  if (typeof tweaks.targetSdkVersion === 'number' && tweaks.targetSdkVersion >= 26) {
    const tSdk = tweaks.targetSdkVersion;
    vars = vars.replace(/targetSdkVersion\\s*=\\s*\\d+/g, \`targetSdkVersion = \${tSdk}\`);
    vars = vars.replace(/compileSdkVersion\\s*=\\s*\\d+/g, \`compileSdkVersion = \${Math.max(tSdk, 35)}\`);
  }
  if (typeof tweaks.minSdkVersion === 'number' && tweaks.minSdkVersion >= 21) {
    vars = vars.replace(/minSdkVersion\\s*=\\s*\\d+/g, \`minSdkVersion = \${tweaks.minSdkVersion}\`);
  }
  fs.writeFileSync(varsPath, vars, 'utf8');
  console.log('Patched android/variables.gradle');
}

const manifestPath = 'android/app/src/main/AndroidManifest.xml';
if (fs.existsSync(manifestPath)) {
  let xml = fs.readFileSync(manifestPath, 'utf8');
  const setAppAttr = (attr, val) => {
    if (typeof val !== 'boolean') return;
    const strVal = val ? 'true' : 'false';
    const re = new RegExp(\`android:\${attr}\\\\s*=\\\\s*"(?:true|false)"\`, 'i');
    if (re.test(xml)) {
      xml = xml.replace(re, \`android:\${attr}="\${strVal}"\`);
    } else {
      xml = xml.replace(/<application\\b/i, \`<application android:\${attr}="\${strVal}"\`);
    }
  };
  setAppAttr('allowBackup', tweaks.allowBackup);
  setAppAttr('usesCleartextTraffic', tweaks.usesCleartextTraffic);
  setAppAttr('debuggable', tweaks.debuggable);

  if (Array.isArray(tweaks.permissionsToRemove)) {
    for (const perm of tweaks.permissionsToRemove) {
      if (typeof perm !== 'string' || !perm.trim()) continue;
      const safePerm = perm.trim().replace(/[^a-zA-Z0-9._-]/g, '');
      if (!safePerm) continue;
      const escaped = safePerm.replace(/[.]/g, '\\\\.');
      xml = xml.replace(
        new RegExp(\`\\\\s*<uses-permission[^>]*android:name=["']\${escaped}["'][^>]*\\\\/?>\`, 'gi'),
        ''
      );
    }
  }
  fs.writeFileSync(manifestPath, xml, 'utf8');
  console.log('Patched AndroidManifest.xml');
}
`,
    });
  }

  files.push({
    path: '.github/workflows/build-apk.yml',
    content: `name: Rebuild Capacitor Android APK

on:
  push:
    branches: [ main, master ]
  workflow_dispatch:

jobs:
  build-apk:
    runs-on: ubuntu-latest

    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Set up Node.js
        uses: actions/setup-node@v4
        with:
          node-version: '22'

      - name: Set up Java 21
        uses: actions/setup-java@v5
        with:
          distribution: temurin
          java-version: '21'

      - name: Install dependencies & add Android
        run: |
          npm install
          npx cap add android
          if [ -f "scripts/apply-android-tweaks.mjs" ]; then
            node scripts/apply-android-tweaks.mjs
          fi
          if [ -f "res-custom/ic_launcher.png" ]; then
            for dir in android/app/src/main/res/mipmap-*; do
              [ -d "$dir" ] && cp res-custom/ic_launcher.png "$dir/ic_launcher.png" || true
              [ -d "$dir" ] && cp res-custom/ic_launcher.png "$dir/ic_launcher_round.png" || true
            done
          fi
          npx cap sync android
          cd android
          chmod +x gradlew
          ./gradlew assembleDebug

      - name: Upload Rebuilt APK Artifact
        uses: actions/upload-artifact@v4
        with:
          name: ${slug}-rebuilt-apk
          path: android/app/build/outputs/apk/debug/app-debug.apk
`,
  });

  return files;
}
