(() => {
  // 1) 根据访问设备自动切换首屏主下载按钮（Windows vs macOS）
  const downloadBtn = document.getElementById('hero-download-btn');
  const downloadLabel = document.getElementById('hero-download-label');
  if (downloadBtn && downloadLabel) {
    const ua = navigator.userAgent || '';
    const isMac = /Macintosh|Mac OS X/i.test(ua) && !/iPhone|iPad/i.test(ua);
    if (isMac) {
      downloadBtn.setAttribute(
        'href',
        'https://github.com/XXm222/ecommerce-batch-listing/releases/download/v0.1.71/GoodsWorkspace-0.1.71-mac-arm64.dmg',
      );
      downloadLabel.textContent = '下载 macOS (Apple Silicon) 版';
    }
  }

  // 2) 顶栏随滚动在深色 Hero 与浅色内容区之间平滑切换
  const header = document.getElementById('site-header');
  const hero = document.querySelector('.hero-stage');
  if (header && hero) {
    const updateHeader = () => {
      const rect = hero.getBoundingClientRect();
      header.classList.toggle('is-light', rect.bottom <= 72);
    };
    updateHeader();
    window.addEventListener('scroll', updateHeader, { passive: true });
    window.addEventListener('resize', updateHeader, { passive: true });
  }

  // 3) 视口渐显动效
  const reveals = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            io.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.08, rootMargin: '0px 0px -24px 0px' },
    );
    reveals.forEach((el) => io.observe(el));
  } else {
    reveals.forEach((el) => el.classList.add('is-visible'));
  }

  // 4) 一键复制商务授权邮箱
  const copyBtn = document.getElementById('copy-email-btn');
  const emailEl = document.getElementById('contact-email');
  if (copyBtn && emailEl) {
    let resetTimer = null;
    copyBtn.addEventListener('click', async () => {
      const email = (emailEl.textContent || '').trim();
      try {
        await navigator.clipboard.writeText(email);
        copyBtn.textContent = '已复制';
      } catch {
        const range = document.createRange();
        range.selectNodeContents(emailEl);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
        copyBtn.textContent = '已选中';
      }
      if (resetTimer) clearTimeout(resetTimer);
      resetTimer = setTimeout(() => {
        copyBtn.textContent = '复制邮箱';
      }, 2000);
    });
  }
})();
