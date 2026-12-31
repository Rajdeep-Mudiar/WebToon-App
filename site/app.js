(() => {
  const REPO = 'Rajdeep-Mudiar/WebToon-App';
  const RELEASES_URL = `https://github.com/${REPO}/releases`;
  const API_URL = `https://api.github.com/repos/${REPO}/releases?per_page=15`;

  const versionChip = document.getElementById('version-chip');
  const downloadCta = document.getElementById('download-cta');
  const downloadCtaBottom = document.getElementById('download-cta-bottom');
  const downloadLabel = document.getElementById('download-label');
  const metaStatus = document.getElementById('meta-status');
  const notesCard = document.getElementById('notes-card');
  const notesVersion = document.getElementById('notes-version');
  const notesBody = document.getElementById('notes-body');

  function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return '';
    const mb = bytes / (1024 * 1024);
    return `${mb.toFixed(1)} MB`;
  }

  function cleanVersion(tag) {
    return (tag || '')
      .replace(/^mobile-v/i, '')
      .replace(/^v/i, '')
      .trim();
  }

  function compareSemver(a, b) {
    const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
    const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
    const len = Math.max(pa.length, pb.length, 3);
    for (let i = 0; i < len; i += 1) {
      if ((pa[i] || 0) > (pb[i] || 0)) return 1;
      if ((pa[i] || 0) < (pb[i] || 0)) return -1;
    }
    return 0;
  }

  async function loadLatestRelease() {
    try {
      const resp = await fetch(API_URL, {
        headers: { Accept: 'application/vnd.github+json' },
      });
      if (!resp.ok) throw new Error('Release feed unavailable');
      const releases = await resp.json();
      if (!Array.isArray(releases)) throw new Error('Unexpected response');

      let latest = null;
      for (const rel of releases) {
        if (rel.draft || rel.prerelease || !rel.tag_name) continue;
        const apk = (rel.assets || []).find((a) =>
          (a.name || '').toLowerCase().endsWith('.apk')
        );
        if (!apk || !apk.browser_download_url) continue;
        const ver = cleanVersion(rel.tag_name);
        if (!latest || compareSemver(ver, latest.ver) > 0) {
          latest = {
            ver,
            tag: rel.tag_name,
            apkUrl: apk.browser_download_url,
            size: apk.size || 0,
            publishedAt: rel.published_at,
            body: (rel.body || '').trim(),
          };
        }
      }

      if (!latest) {
        versionChip.textContent = 'Android APK · Coming Soon';
        metaStatus.textContent = 'No APK release published yet — check GitHub Releases for builds.';
        downloadCta.href = RELEASES_URL;
        downloadCtaBottom.href = RELEASES_URL;
        return;
      }

      versionChip.textContent = `Latest v${latest.ver}`;
      downloadCta.href = latest.apkUrl;
      downloadCtaBottom.href = latest.apkUrl;
      downloadLabel.textContent = `Download APK (v${latest.ver})`;

      const parts = [`v${latest.ver}`];
      const sizeStr = formatBytes(latest.size);
      if (sizeStr) parts.push(sizeStr);
      if (latest.publishedAt) {
        const d = new Date(latest.publishedAt);
        parts.push(
          d.toLocaleDateString(undefined, {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
          })
        );
      }
      parts.push('Android 7.0+');
      metaStatus.textContent = parts.join(' · ');

      if (latest.body) {
        notesVersion.textContent = `v${latest.ver}`;
        notesBody.textContent = latest.body;
        notesCard.hidden = false;
      }
    } catch {
      versionChip.textContent = 'Android APK';
      metaStatus.textContent = 'Tap download to open the latest release on GitHub.';
      downloadCta.href = RELEASES_URL;
      downloadCtaBottom.href = RELEASES_URL;
    }
  }

  loadLatestRelease();
})();
