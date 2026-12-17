import React from 'react';
import { api } from '../../lib/api';
import { getStudentCourseProgress, getStudentEngagement, getStudentProgressReports } from '../../lib/studentViewApi';
import { brandName, getSettings } from '../../lib/settingsStore';
import { formatMoney as formatMinor, currencySymbol } from '../../lib/money';
import { instituteLocale } from '../../lib/localisation';

/**
 * Builds the Student 360 PDF (A4 portrait) and downloads it.
 *
 * Takes what the page already holds (profile, s360, courses and, when the
 * "On the app" section has loaded, its engagement read for the season shown)
 * and reads the rest the screen shows: lectures watched, progress reports and
 * scholarships. react-pdf and the document are loaded on first use, so they
 * stay out of the main bundle.
 */

// The PDF font has Latin glyphs only: a symbol such as ₹ is written as its code.
function money(minor, currency) {
  const symbol = currencySymbol(currency);
  return /^[\x20-\x7e]*$/.test(symbol) ? formatMinor(minor, { currency }) : formatMinor(minor, { currency, symbol: `${currency || 'INR'} ` });
}

// The photo as a PNG data URL, or null when it cannot be read (CORS, missing).
function photoDataUrl(url) {
  if (!url) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new window.Image();
    const timer = setTimeout(() => resolve(null), 6000);
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      clearTimeout(timer);
      try {
        const side = Math.min(img.naturalWidth, img.naturalHeight);
        const canvas = document.createElement('canvas');
        canvas.width = 240;
        canvas.height = 240;
        canvas.getContext('2d').drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 240, 240);
        resolve(canvas.toDataURL('image/jpeg', 0.9));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => { clearTimeout(timer); resolve(null); };
    img.src = url;
  });
}

const optional = (promise) => promise.catch(() => null);

export default async function exportStudent360Report({ candidateId, profile, s360, courses, engagement }) {
  const [renderer, { default: Student360ReportDocument }, settings, freshEngagement, courseProgress, reports, scholarships, photo] = await Promise.all([
    import('@react-pdf/renderer'),
    import('./Student360ReportDocument'),
    optional(getSettings()),
    engagement ? Promise.resolve(engagement) : optional(getStudentEngagement(candidateId)),
    optional(getStudentCourseProgress(candidateId)),
    optional(getStudentProgressReports(candidateId)),
    optional(api.get('/admin/scholarships', { params: { candidateId, page: 1, perPage: 50 } }).then(({ data }) => (Array.isArray(data?.data) ? data.data : []))),
    photoDataUrl(profile.photo),
  ]);

  const now = new Date();
  const generatedAt = now.toLocaleString(instituteLocale(), { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  const doc = (
    <Student360ReportDocument
      brand={brandName(settings || undefined)}
      generatedAt={generatedAt}
      profile={profile}
      s360={s360}
      courses={courses}
      engagement={freshEngagement}
      courseProgress={courseProgress}
      reports={Array.isArray(reports) ? reports : []}
      scholarships={scholarships}
      photo={photo}
      formatMoney={money}
    />
  );
  const blob = await renderer.pdf(doc).toBlob();

  const slug = String(profile.name || `student-${candidateId}`).trim().replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Student-360-${slug}-${now.toISOString().slice(0, 10)}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return blob;
}
