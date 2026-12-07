import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const STACK_CACHE_TTL_MS = 15_000;
const MAX_CONFIG_READ_BYTES = 64 * 1024;
const stackCache = new Map();

function readSmallFile(filePath) {
  try {
    if (!existsSync(filePath)) return '';
    const st = statSync(filePath);
    if (!st.isFile() || st.size === 0 || st.size > MAX_CONFIG_READ_BYTES) return '';
    return readFileSync(filePath, 'utf8');
  } catch {
    return '';
  }
}

function detectNodeStack(pkgText, rootDir) {
  let pkg = null;
  try {
    pkg = JSON.parse(pkgText);
  } catch {
    return 'Node.js';
  }
  const deps = {
    ...(pkg?.dependencies || {}),
    ...(pkg?.devDependencies || {}),
    ...(pkg?.peerDependencies || {}),
  };
  const has = (name) => Object.prototype.hasOwnProperty.call(deps, name);

  if (has('next') || existsSync(path.join(rootDir, 'next.config.js')) || existsSync(path.join(rootDir, 'next.config.mjs')) || existsSync(path.join(rootDir, 'next.config.ts'))) {
    return 'Next.js';
  }
  if (has('nuxt') || has('nuxt3')) return 'Nuxt';
  if (has('astro')) return 'Astro';
  if (has('@sveltejs/kit')) return 'SvelteKit';
  if (has('svelte')) return 'Svelte';
  if (has('vue')) return 'Vue';
  if (has('@angular/core')) return 'Angular';
  if (has('@remix-run/react') || has('react-router')) return 'Remix';
  if (has('@tauri-apps/api') || has('@tauri-apps/cli')) return 'Tauri';
  if (has('electron')) return 'Electron';
  if (has('react-native') || has('expo')) return 'React Native';
  if (has('react')) return 'React';
  if (has('@nestjs/core')) return 'NestJS';
  if (has('hono')) return 'Hono';
  if (has('fastify')) return 'Fastify';
  if (has('express')) return 'Express';
  if (has('vite')) return 'Vite';
  if (has('typescript') || existsSync(path.join(rootDir, 'tsconfig.json'))) return 'TypeScript';
  return 'Node.js';
}

function detectPythonStack(text) {
  const lower = String(text || '').toLowerCase();
  if (lower.includes('fastapi')) return 'FastAPI';
  if (lower.includes('django')) return 'Django';
  if (lower.includes('flask')) return 'Flask';
  if (lower.includes('torch') || lower.includes('pytorch')) return 'PyTorch';
  return 'Python';
}

export function detectWorkspaceTechStack(workspaceDir, { nowMs = Date.now(), skipCache = false } = {}) {
  const cleaned = String(workspaceDir || '').replace(/^file:\/\/\//i, '').trim();
  if (!cleaned) return '';

  const rootDir = path.resolve(cleaned);
  if (!skipCache) {
    const cached = stackCache.get(rootDir);
    if (cached && nowMs - cached.checkedAtMs < STACK_CACHE_TTL_MS) {
      return cached.value;
    }
  }

  let stack = '';
  try {
    if (existsSync(rootDir) && statSync(rootDir).isDirectory()) {
      const pkgText = readSmallFile(path.join(rootDir, 'package.json'));
      if (pkgText) {
        stack = detectNodeStack(pkgText, rootDir);
      } else if (existsSync(path.join(rootDir, 'Cargo.toml'))) {
        const cargo = readSmallFile(path.join(rootDir, 'Cargo.toml')).toLowerCase();
        stack = cargo.includes('tauri') ? 'Tauri' : 'Rust';
      } else if (existsSync(path.join(rootDir, 'pubspec.yaml'))) {
        const pubspec = readSmallFile(path.join(rootDir, 'pubspec.yaml')).toLowerCase();
        stack = pubspec.includes('flutter') ? 'Flutter' : 'Dart';
      } else if (existsSync(path.join(rootDir, 'project.godot'))) {
        stack = 'Godot';
      } else if (existsSync(path.join(rootDir, 'go.mod'))) {
        stack = 'Go';
      } else if (existsSync(path.join(rootDir, 'pyproject.toml')) || existsSync(path.join(rootDir, 'requirements.txt'))) {
        const pyText =
          readSmallFile(path.join(rootDir, 'pyproject.toml')) ||
          readSmallFile(path.join(rootDir, 'requirements.txt'));
        stack = detectPythonStack(pyText);
      } else if (existsSync(path.join(rootDir, 'composer.json'))) {
        const comp = readSmallFile(path.join(rootDir, 'composer.json')).toLowerCase();
        stack = comp.includes('laravel/framework') ? 'Laravel' : 'PHP';
      } else if (existsSync(path.join(rootDir, 'pom.xml')) || existsSync(path.join(rootDir, 'build.gradle')) || existsSync(path.join(rootDir, 'build.gradle.kts'))) {
        const buildText =
          readSmallFile(path.join(rootDir, 'pom.xml')) ||
          readSmallFile(path.join(rootDir, 'build.gradle.kts')) ||
          readSmallFile(path.join(rootDir, 'build.gradle'));
        if (buildText.toLowerCase().includes('spring-boot')) stack = 'Spring Boot';
        else if (existsSync(path.join(rootDir, 'build.gradle.kts'))) stack = 'Kotlin';
        else stack = 'Java';
      } else if (existsSync(path.join(rootDir, 'Gemfile'))) {
        const gem = readSmallFile(path.join(rootDir, 'Gemfile')).toLowerCase();
        stack = gem.includes('rails') ? 'Rails' : 'Ruby';
      } else if (existsSync(path.join(rootDir, 'Package.swift'))) {
        stack = 'Swift';
      } else if (existsSync(path.join(rootDir, 'CMakeLists.txt'))) {
        stack = 'C++';
      } else if (existsSync(path.join(rootDir, 'plugin.json'))) {
        let ver = '';
        try {
          const manifest = JSON.parse(readSmallFile(path.join(rootDir, 'plugin.json')) || '{}');
          if (typeof manifest.version === 'string' && /^v?\d+\.\d+/.test(manifest.version.trim())) {
            ver = manifest.version.trim().replace(/^v/i, '');
          }
        } catch {}
        stack = ver ? `Antigravity Plugin v${ver}` : 'Antigravity Plugin';
      } else {
        const entries = readdirSync(rootDir).slice(0, 40);
        if (entries.some((f) => /\.(csproj|sln)$/i.test(f))) {
          stack = '.NET';
        }
      }
    }
  } catch {
    stack = '';
  }

  if (!skipCache) {
    if (stackCache.size > 32) stackCache.clear();
    stackCache.set(rootDir, { checkedAtMs: nowMs, value: stack });
  }
  return stack;
}
