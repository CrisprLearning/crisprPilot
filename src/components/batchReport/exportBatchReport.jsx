import React from 'react';
import { apiError } from '../../lib/api';
import { getBatchCommunity } from '../../lib/batchPerformanceApi';
import { instituteLocale } from '../../lib/localisation';
import { formatInstitute, instituteToday } from '../../lib/instituteTime';
import { downloadBlob, photoDataUrl } from '../../lib/pdfAssets';
import { brandName, getSettings } from '../../lib/settingsStore';

/**
 * Builds the Batch Performance PDF (A4 landscape) and downloads it; resolves
 * to the file's name.
 *
 * Takes what the page holds: the report, the view derived from it and, once
 * its section has loaded, the Community read. Community is read here when the
 * page does not have it yet; if that fails the report says so in its place.
 * react-pdf and the document are loaded on first use, so they stay out of the
 * main bundle.
 */
const stampOptions = { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' };

async function photosOf(students) {
  const urls = [...new Set(students.map((s) => s.photo).filter(Boolean))];
  const photos = {};
  // A few at a time, and never more than 12 seconds in all: initials stand in for the rest.
  const until = Date.now() + 12000;
  const next = async () => {
    while (urls.length && Date.now() < until) {
      const url = urls.shift();
      photos[url] = await photoDataUrl(url, 72);
    }
  };
  await Promise.all(Array.from({ length: 8 }, next));
  return photos;
}

export async function buildBatchReport({ report, view, community, selection }) {
  const [renderer, { default: BatchReportDocument }, settings, communityRead] = await Promise.all([
    import('@react-pdf/renderer'),
    import('./BatchReportDocument'),
    getSettings().catch(() => null),
    community
      ? { data: community }
      : getBatchCommunity(selection).then((data) => ({ data }), (e) => ({ error: apiError(e, 'Could not load the community view.').message })),
  ]);
  const photos = await photosOf([...view.students, ...(communityRead.data?.students || [])]);
  return renderer.pdf(
    <BatchReportDocument
      brand={brandName(settings || undefined)}
      generatedAt={formatInstitute(Date.now(), stampOptions)}
      updatedAt={formatInstitute(Date.parse(report.scope.generatedAt), stampOptions)}
      locale={instituteLocale()}
      report={report}
      view={view}
      community={communityRead.data || null}
      communityError={communityRead.error || ''}
      photos={photos}
    />,
  ).toBlob();
}

export default async function exportBatchReport(input) {
  const blob = await buildBatchReport(input);
  const { batches, course } = input.report.scope;
  const name = batches.length === 1 ? batches[0].name : course?.title || `${batches.length} batches`;
  const slug = name.trim().replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'report';
  const file = `Batch-Performance-${slug}-${instituteToday()}.pdf`;
  downloadBlob(blob, file);
  return file;
}
