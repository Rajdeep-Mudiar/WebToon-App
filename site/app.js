(() => {
  const REPO = 'Rajdeep-Mudiar/WebToon-App';
  const RELEASES_URL = `https://github.com/${REPO}/releases`;
  const API_URL = `https://api.github.com/repos/${REPO}/releases?per_page=30`;

  const versionChip = document.getElementById('version-chip');
  const downloadCta = document.getElementById('download-cta');
  const downloadCtaBottom = document.getElementById('download-cta-bottom');
  const downloadLabel = document.getElementById('download-label');
  const desktopCta = document.getElementById('desktop-cta');
  const desktopLabel = document.getElementById('desktop-label');
  const metaStatus = document.getElementById('meta-status');
  const desktopMeta = document.getElementById('desktop-meta');
  const desktopStatus = document.getElementById('desktop-status');
  const notesCard = document.getElementById('notes-card');
  const notesVersion = document.getElementById('notes-version');
  const notesBody = document.getElementById('notes-body');

  function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return '';
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  function cleanVersion(tag) {
    return (tag || '')
      .replace(/^mobile-v/i, '')
      .replace(/^v/i, '')
      .split('-')[0]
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

  function formatReleaseMeta(item, platformLabel) {
    const parts = [`${platformLabel} v${item.ver}`];
    const sizeStr = formatBytes(item.size);
    if (sizeStr) parts.push(sizeStr);
    if (item.publishedAt) {
      const d = new Date(item.publishedAt);
      parts.push(
        d.toLocaleDateString(undefined, {
          year: 'numeric',
          month: 'short',
          day: 'numeric',
        })
      );
    }
    return parts.join(' · ');
  }

  async function loadLatestReleases() {
    try {
      const resp = await fetch(API_URL, {
        headers: { Accept: 'application/vnd.github+json' },
        cache: 'no-store',
      });
      if (!resp.ok) throw new Error('Release feed unavailable');
      const releases = await resp.json();
      if (!Array.isArray(releases)) throw new Error('Unexpected response');

      // Keep strictly ONLY the single newest version per platform (Android & Windows)
      let latestAndroid = null;
      let latestDesktop = null;

      for (const rel of releases) {
        if (rel.draft || rel.prerelease || !rel.tag_name) continue;
        const ver = cleanVersion(rel.tag_name);
        const assets = rel.assets || [];

        const apk = assets.find((a) => (a.name || '').toLowerCase().endsWith('.apk'));
        if (apk?.browser_download_url) {
          if (!latestAndroid || compareSemver(ver, latestAndroid.ver) > 0) {
            latestAndroid = {
              ver,
              url: apk.browser_download_url,
              size: apk.size || 0,
              publishedAt: rel.published_at,
              body: (rel.body || '').trim(),
            };
          }
        }

        const installer =
          assets.find((a) => (a.name || '').toLowerCase().endsWith('.exe')) ||
          assets.find((a) => (a.name || '').toLowerCase().endsWith('.msi'));
        if (installer?.browser_download_url) {
          if (!latestDesktop || compareSemver(ver, latestDesktop.ver) > 0) {
            latestDesktop = {
              ver,
              url: installer.browser_download_url,
              size: installer.size || 0,
              publishedAt: rel.published_at,
              body: (rel.body || '').trim(),
            };
          }
        }
      }

      if (latestAndroid) {
        versionChip.textContent = `Latest v${latestAndroid.ver}`;
        downloadCta.href = latestAndroid.url;
        downloadCtaBottom.href = latestAndroid.url;
        downloadLabel.textContent = `Download APK (v${latestAndroid.ver})`;
        metaStatus.textContent = `${formatReleaseMeta(latestAndroid, 'Android')} · Android 7.0+`;
      } else {
        versionChip.textContent = 'Android APK · Coming Soon';
        downloadCta.href = RELEASES_URL;
        downloadCtaBottom.href = RELEASES_URL;
        metaStatus.textContent = 'No APK release published yet — check back soon!';
      }

      if (latestDesktop) {
        desktopCta.href = latestDesktop.url;
        desktopLabel.textContent = `Windows (v${latestDesktop.ver})`;
        desktopStatus.textContent = formatReleaseMeta(latestDesktop, 'Windows');
        desktopMeta.hidden = false;
      } else {
        desktopCta.href = `${RELEASES_URL}/latest`;
        desktopLabel.textContent = 'Windows Desktop';
        desktopMeta.hidden = true;
      }

      const newestNotes = latestAndroid?.body ? latestAndroid : latestDesktop;
      if (newestNotes?.body) {
        notesVersion.textContent = `v${newestNotes.ver}`;
        notesBody.textContent = newestNotes.body;
        notesCard.hidden = false;
      } else {
        notesCard.hidden = true;
      }
    } catch {
      versionChip.textContent = 'Latest Release';
      metaStatus.textContent = 'Tap download to open the latest release on GitHub.';
      downloadCta.href = RELEASES_URL;
      downloadCtaBottom.href = RELEASES_URL;
      desktopCta.href = `${RELEASES_URL}/latest`;
    }
  }

  loadLatestReleases();
})();
