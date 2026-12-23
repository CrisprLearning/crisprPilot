import React from 'react';
import { api } from '../../lib/api';
import { getStudentCourseProgress, getStudentEngagement, getStudentProgressReports } from '../../lib/studentViewApi';
import { brandName, getSettings } from '../../lib/settingsStore';
import { instituteLocale } from '../../lib/localisation';
import { downloadBlob, pdfMoney, photoDataUrl } from '../../lib/pdfAssets';

/**
 * Builds the Student 360 PDF (A4 portrait) and downloads it.
 *
 * Takes what the page already holds (profile, s360, courses and, when the
 * "On the app" section has loaded, its engagement read for the season shown)
 * and reads the rest the screen shows: lectures watched, progress reports and
 * scholarships. react-pdf and the document are loaded on first use, so they
 * stay out of the main bundle.
 */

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
      formatMoney={pdfMoney}
    />
  );
  const blob = await renderer.pdf(doc).toBlob();

  const slug = String(profile.name || `student-${candidateId}`).trim().replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');
  downloadBlob(blob, `Student-360-${slug}-${now.toISOString().slice(0, 10)}.pdf`);
  return blob;
}
