import { measure, readSheet, toCsv } from '../../scripts/videos/metrics';

it('round-trips a sheet and measures it', () => {
  const sheet = toCsv([
    { question: 'Q1', position: 1, videoId: 'a', title: 'Paging, "fully"', reviewer1: 'yes', reviewer2: 'yes' },
    { question: 'Q1', position: 2, videoId: 'b', title: '=HYPERLINK("x")', reviewer1: 'no', reviewer2: 'yes' },
    { question: 'Q2', position: 1, videoId: 'c', title: 'TCP', reviewer1: 'Yes', reviewer2: '' },
    { question: 'Q3', position: 0, videoId: '', title: '', reviewer1: '', reviewer2: '' }
  ]);
  expect(sheet).toContain(`"'=HYPERLINK(""x"")"`);
  expect(measure(readSheet(sheet))).toEqual({
    rows: 4, judged: 3, precisionAt3: 0.75, relevanceAcceptance: 0.667, incorrectRate: 0,
    duplicateRate: 0, questionsWithoutVideo: 0.333, reviewerAgreement: 0.5
  });
});
