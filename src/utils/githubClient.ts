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
  content: string;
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
  try {
    const data = (await res.json()) as { message?: string };
    if (data?.message) return `${data.message} (${res.status})`;
  } catch {
    // ignore JSON error
  }
  return `${fallback} (${res.status})`;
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

    const putRes = await fetch(url, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        message: params.commitMessage || `Update ${safePath} via ArevirVan AI`,
        content: encodeUtf8Base64(file.content),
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
      }
    );
  }

  return files;
}
