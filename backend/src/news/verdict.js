// After a refresh: is it worth a commit, and is it worth redeploying the API? (The data files live in git and Render deploys main on every push, so a commit that changes nothing a visitor
// can see says so with [skip render].)
//   commit  a story was added or corrected, or at least one source was read (so "last checked" moves). A run in which nothing could be read changes nothing and is not committed.
//   deploy  a story changed, or it is the morning refresh: once a day the deployed copy gets the true "last checked" time even on a day with no news.
export function decide({ articlesChanged, successAdvanced, slot }) {
  const commit = Boolean(articlesChanged || successAdvanced);
  const deploy = commit && Boolean(articlesChanged || /\bAM$/.test(slot ?? ''));
  const reason = !commit ? 'nothing could be read, so nothing is kept'
    : articlesChanged ? 'stories were added or corrected'
      : deploy ? 'no new stories; the morning check moves "last checked"' : 'no new stories; the sources were read again';
  return { commit, deploy, reason };
}
