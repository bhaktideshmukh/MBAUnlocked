/**
 * Idempotent E2E fixture seeder for local & CI Playwright smoke tests.
 * Safety guard: refuses to run unless DATABASE_URL points to localhost / 127.0.0.1.
 */
import { PrismaClient } from '@prisma/client';

const dbUrl = process.env.DATABASE_URL || '';
if (!/^postgres(ql)?:\/\/([^@]*@)?(localhost|127\.0\.0\.1)[:/]/.test(dbUrl)) {
  console.error(
    'REFUSED: scripts/seed_e2e.ts only runs against localhost / 127.0.0.1 databases.'
  );
  process.exit(1);
}

const prisma = new PrismaClient();

const FIXTURES = [
  {
    id: 'e2e-iima-approved-1',
    collegeId: 'iima',
    category: 'General',
    gradField: 'Engineering',
    gender: 'Female',
    catPercentile: '99.7',
    workExperience: '18',
    companyName: 'Example Corp',
    hasMasters: false,
    panelSize: 2,
    date: new Date('2026-02-15T00:00:00.000Z'),
    verdict: 'Converted',
    anonymous: true,
    contactInfo: null,
    fullText:
      'E2E approved fixture transcript 1 for IIM Ahmedabad. Panel asked about economics, statistics, and work experience trade-offs.',
    sourceType: 'COMMUNITY' as const,
    moderationStatus: 'APPROVED' as const,
    interviewSeason: '2026',
    interviewYear: 2026,
  },
  {
    id: 'e2e-iima-approved-2',
    collegeId: 'iima',
    category: 'OBC',
    gradField: 'Commerce',
    gender: 'Male',
    catPercentile: '99.1',
    workExperience: '0',
    companyName: null,
    hasMasters: false,
    panelSize: 0,
    date: new Date('2025-03-02T00:00:00.000Z'),
    verdict: 'Waitlisted',
    anonymous: true,
    contactInfo: null,
    fullText:
      'E2E approved fixture transcript 2 for IIM Ahmedabad. Discussed accounting fundamentals, budgeting, and recent policy news.',
    sourceType: 'REDDIT' as const,
    sourceId: 'e2e-post-2',
    moderationStatus: 'APPROVED' as const,
    interviewSeason: '2025',
    interviewYear: 2025,
  },
  {
    id: 'e2e-iima-pending-hidden',
    collegeId: 'iima',
    category: 'General',
    gradField: 'Arts',
    gender: 'Female',
    catPercentile: '98.5',
    workExperience: '12',
    companyName: null,
    hasMasters: false,
    panelSize: 2,
    date: new Date('2026-02-20T00:00:00.000Z'),
    verdict: 'Unknown',
    anonymous: true,
    contactInfo: null,
    fullText: 'E2E_PENDING_SECRET_MUST_NOT_APPEAR unapproved moderation fixture.',
    sourceType: 'COMMUNITY' as const,
    moderationStatus: 'PENDING' as const,
    interviewSeason: '2026',
    interviewYear: 2026,
  },
];

async function main() {
  for (const row of FIXTURES) {
    await prisma.transcript.upsert({
      where: { id: row.id },
      update: row,
      create: row,
    });
  }
  console.log(`Seeded ${FIXTURES.length} E2E fixtures (2 APPROVED, 1 PENDING) for iima.`);
}

main()
  .catch((err) => {
    console.error('E2E seed failed:', err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
