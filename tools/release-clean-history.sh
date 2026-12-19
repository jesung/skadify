#!/usr/bin/env bash
# The clean-history release commit (owner decision 26: "Version number for launch will be v1.0.0 with a clean
# history"; decision 34 for what the public commit holds; docs/HOSTING.md). Makes, in this repository only, one commit
# with no parent whose tree is the release commit's tree minus exactly the excluded files, on a new local branch. It
# never touches the working tree or the index, never runs hooks, and never contacts a remote: it prints the push and
# tag commands for the owner to run. They name the remote `public`, the new public repository (owner decision 41:
# `origin` is then the private skadify-archive): for release/v1.0.0 a plain push to its empty `main`, for any other
# branch (the rollback) a force push leased on `public`'s `main`.
#
# Usage: tools/release-clean-history.sh [commit] [--public] [--exclude <path>]... [--branch <name>]
#                                       [--message <text>] [--author "Name <email>"] [--date <date>]
#   commit     the release commit (default HEAD)
#   --public   the public release (decision 34): leaves out docs/research/ and every file under .mergereceipt/ except
#              .mergereceipt/config.json, listed from the commit's own tree; author and committer
#              "Jesung Park <5534099+jesung@users.noreply.github.com>"; message "skadify 1.0.0", a blank line and
#              "Built with mergereceipt: https://mergereceipt.com". --author and --message replace the preset's values,
#              --exclude adds to its list
#   --exclude  a path (file or directory) of the commit to leave out
#   --branch   the local branch to create (default release/v1.0.0); refused if it exists
#   --message  the commit message (default "skadify 1.0.0"); written as given, with no trailer
#   --author   author and committer of the commit; required without --public (git's configured identity is never used,
#              since this is the only commit of the public history)
#   --date     author and committer date (default: now)
# Refuses a tree whose RELEASE-NOTES.md still holds its "Before release" block, and, with the default message (it
# says "skadify 1.0.0"), one whose package.json is not version 1.0.0; a rollback passes its own --message.
set -euo pipefail

PUBLIC_AUTHOR='Jesung Park <5534099+jesung@users.noreply.github.com>'
PUBLIC_MESSAGE=$'skadify 1.0.0\n\nBuilt with mergereceipt: https://mergereceipt.com'
PUBLIC_KEEP=.mergereceipt/config.json

commit=HEAD
branch=release/v1.0.0
message=''
author=''
date=''
public=0
excludes=()
positional=0
while [ $# -gt 0 ]; do
  case "$1" in
    --public) public=1; shift ;;
    --exclude) excludes+=("${2:?--exclude needs a path}"); shift 2 ;;
    --branch) branch="${2:?--branch needs a name}"; shift 2 ;;
    --message) message="${2:?--message needs text}"; shift 2 ;;
    --author) author="${2:?--author needs \"Name <email>\"}"; shift 2 ;;
    --date) date="${2:?--date needs a date}"; shift 2 ;;
    -h|--help) sed -n '2,25p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    -*) echo "release-clean-history: unknown option $1" >&2; exit 2 ;;
    *)
      if [ "$positional" -eq 1 ]; then echo "release-clean-history: one commit at most" >&2; exit 2; fi
      commit="$1"; positional=1; shift ;;
  esac
done

die() { echo "release-clean-history: $*" >&2; exit 1; }

# The default message names version 1.0.0: only then is the tree's version checked (below).
says_version=0
[ -n "$message" ] || says_version=1
if [ "$public" -eq 1 ]; then
  [ -n "$author" ] || author=$PUBLIC_AUTHOR
  [ -n "$message" ] || message=$PUBLIC_MESSAGE
else
  [ -n "$author" ] || die "pass --author \"Name <email>\" (or --public): git's configured identity is never used for this commit"
  [ -n "$message" ] || message='skadify 1.0.0'
fi

git rev-parse --git-dir >/dev/null 2>&1 || die "not in a git repository"
# Paths given to ls-tree and rm are read from the current directory: work from the top so they are the tree's own.
top=$(git rev-parse --show-toplevel) || die "not in a working tree"
cd "$top"
export LC_ALL=C
source_commit=$(git rev-parse --verify --quiet "${commit}^{commit}") || die "no commit $commit"
source_tree=$(git rev-parse "${source_commit}^{tree}")
git check-ref-format "refs/heads/$branch" || die "not a branch name: $branch"
if git show-ref --verify --quiet "refs/heads/$branch"; then die "branch $branch exists; delete it or pass --branch"; fi

if git cat-file -e "${source_commit}:RELEASE-NOTES.md" 2>/dev/null &&
  grep -q '^## Before release' <(git show "${source_commit}:RELEASE-NOTES.md"); then
  die "RELEASE-NOTES.md at $commit still has its 'Before release' block: confirm or change each line, delete the block, commit, then run this again"
fi
# The default message says "skadify 1.0.0": the tree it is made from must be that version, not a preview.
if [ "$says_version" = 1 ]; then
  version=$(git show "${source_commit}:package.json" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).version))') ||
    die "cannot read the version from package.json at $commit"
  [ "$version" = 1.0.0 ] || die "package.json at $commit is version $version, not 1.0.0: set it (and package-lock.json) back, commit, then run this again"
fi

name=${author% <*}
email=${author##*<}
email=${email%>}
[ -n "$name" ] && [ -n "$email" ] && [ "$name" != "$author" ] || die "--author must read \"Name <email>\""

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# The files to leave out, one NUL-terminated path each, read from the source commit's own tree.
: >"$work/expected"
if [ "$public" -eq 1 ]; then
  git cat-file -e "${source_commit}:${PUBLIC_KEEP}" 2>/dev/null || die "--public keeps $PUBLIC_KEEP, which $commit does not have"
  git ls-tree -r -z --name-only "$source_commit" -- docs/research .mergereceipt |
    while IFS= read -r -d '' path; do
      [ "$path" = "$PUBLIC_KEEP" ] || printf '%s\0' "$path"
    done >>"$work/expected"
  [ -s "$work/expected" ] || die "--public found nothing to leave out in $commit: no docs/research/ and nothing under .mergereceipt/ but $PUBLIC_KEEP"
fi
for path in "${excludes[@]+"${excludes[@]}"}"; do
  git cat-file -e "${source_commit}:${path}" 2>/dev/null || die "--exclude $path: not in $commit"
  GIT_LITERAL_PATHSPECS=1 git ls-tree -r -z --name-only "$source_commit" -- "$path" >>"$work/expected"
done
sort -z -u "$work/expected" -o "$work/expected"
excluded_count=$(tr -cd '\0' <"$work/expected" | wc -c)

# The tree: the source tree read into a temporary index, without the excluded files.
tree=$source_tree
if [ "$excluded_count" -gt 0 ]; then
  GIT_INDEX_FILE=$work/index git read-tree "$source_commit"
  GIT_INDEX_FILE=$work/index GIT_LITERAL_PATHSPECS=1 \
    git rm -f --cached --quiet --pathspec-file-nul --pathspec-from-file="$work/expected"
  tree=$(GIT_INDEX_FILE=$work/index git write-tree)
fi

# The check, before any commit is made: the release tree is the source tree minus exactly the excluded files.
git diff-tree -r -z --no-renames --name-status "$source_tree" "$tree" |
  while IFS= read -r -d '' status && IFS= read -r -d '' path; do
    [ "$status" = D ] || { echo "release-clean-history: $path is $status between the trees, not deleted" >&2; exit 1; }
    printf '%s\0' "$path"
  done >"$work/actual" || die "the release tree differs from the source tree by more than the excluded files"
sort -z -u "$work/actual" -o "$work/actual"
cmp -s "$work/expected" "$work/actual" || die "the release tree does not lack exactly the excluded files; nothing was made"
if [ "$public" -eq 1 ]; then
  git cat-file -e "${tree}:${PUBLIC_KEEP}" 2>/dev/null || die "--public keeps $PUBLIC_KEEP, which an --exclude removed"
fi

export GIT_AUTHOR_NAME=$name GIT_AUTHOR_EMAIL=$email GIT_COMMITTER_NAME=$name GIT_COMMITTER_EMAIL=$email
if [ -n "$date" ]; then export GIT_AUTHOR_DATE=$date GIT_COMMITTER_DATE=$date; fi

# commit-tree runs no hook and adds nothing to the message.
new_commit=$(printf '%s\n' "$message" | git commit-tree "$tree")
git update-ref "refs/heads/$branch" "$new_commit" ""

echo "source commit  $source_commit"
echo "source tree    $source_tree"
echo "release tree   $(git rev-parse "${new_commit}^{tree}")"
if [ "$excluded_count" -eq 0 ]; then
  echo "trees equal:   yes, the release commit holds exactly the source commit's files"
else
  echo "trees:         release tree = source tree minus exactly these $excluded_count files (checked):"
  tr '\0' '\n' <"$work/expected" | sed 's/^/  /'
fi
echo "release commit $new_commit on local branch $branch (no parent)"
git log -1 --format='author         %an <%ae> %ad%ncommitter      %cn <%ce> %cd' "$new_commit"
echo "message:"
git log -1 --format='%B' "$new_commit" | sed -e '$ { /^$/d; }' -e 's/^/  | /'
echo
echo "Not run. After the owner's go-ahead (docs/HOSTING.md, release checklist or rollback), to the new public"
echo "repository as the remote 'public' (step 5d; check 'git remote -v' first: 'origin' is the private archive):"
if [ "$branch" = release/v1.0.0 ]; then
  # The new repository is empty: its first main is this commit, no force needed.
  echo "  git push public $branch:main"
  # An annotated tag's tagger is the committer identity, which the environment and config would otherwise supply.
  echo "  GIT_COMMITTER_NAME=$(printf %q "$name") GIT_COMMITTER_EMAIL=$(printf %q "$email") git tag -a v1.0.0 -m 'skadify 1.0.0' $new_commit"
  echo "  git push public v1.0.0"
else
  echo "  git push --force-with-lease=main:$(git rev-parse --verify --quiet refs/remotes/public/main || echo '<main sha on the public repository>') public $branch:main"
fi
echo "To discard it instead:"
echo "  git branch -D $branch"
