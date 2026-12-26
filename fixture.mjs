import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const ticket = readFileSync(new URL('./ticket.html', import.meta.url), 'utf8')

// Only our own static fixture enters this temporary repository. No checkouts
// of user projects, dependency installation or repository scripts.
export function fixture() {
  const cwd = mkdtempSync(join(tmpdir(), 'blameframe-'))
  const dispose = () => rmSync(cwd, { recursive: true, force: true })
  const fixed = '2026-06-12T12:00:00Z'
  const git = (...args) => execFileSync('git', [
    '-c', 'user.name=Example', '-c', 'user.email=fixture@example.invalid',
    '-c', 'core.hooksPath=disabled', '-c', 'commit.gpgSign=false', ...args
  ], {
    cwd, encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME: cwd, GIT_CONFIG_NOSYSTEM: '1',
      GIT_AUTHOR_DATE: fixed, GIT_COMMITTER_DATE: fixed }
  }).trimEnd()
  const put = (path, text) => writeFileSync(join(cwd, path), text + '\n')
  const revisions = []
  function commit(label, files) {
    for (const [path, content] of Object.entries(files)) put(path, content)
    git('add', '--', ...Object.keys(files))
    git('commit', '-q', '-m', label)
    const sha = git('rev-parse', 'HEAD')
    const parent = git('log', '-1', '--format=%P') || null
    const diff = parent ? git('diff', '--no-ext-diff', parent, sha) : ''
    revisions.push({ sha, parent, label, diff })
  }
  try {
    git('init', '-q')
    commit('Add the booking summary', {
      'ticket.html': ticket, 'layout.css': '#book { right: 0 }',
      'theme.css': '#book { background: #175748 }'
    })
    commit('Adjust the action row', { 'layout.css': '#book { left: 0 }' })
    commit('Align the action to the end', { 'layout.css': '#book { right: 0 }' })
    commit('Use logical positioning', { 'layout.css': '#book { inset-inline-start: 0 }' })
    commit('Update the primary color', { 'theme.css': '#book { background: #195be1 }' })
    commit('Shorten the travel date', {
      'ticket.html': ticket.replace('Saturday · 12 June', 'Sat · 12 Jun')
    })
    const read = (ref, name) => ref ? git('show', ref + ':' + name) : readFileSync(join(cwd, name), 'utf8')
    const source = ref => ({
      html: read(ref, 'ticket.html'),
      style: read(ref, 'layout.css') + '\n' + read(ref, 'theme.css')
    })
    function reverse(sha) {
      if (!revisions.some(r => r.sha === sha)) throw new Error('Unknown revision')
      // Apply the inverse of the measured boundary to the latest tree.
      git('revert', '--no-commit', sha)
      const snapshot = source(null)
      // Isolate each experiment on our disposable fixture, never the caller's tree.
      git('restore', '--source=HEAD', '--staged', '--worktree', '--', 'ticket.html', 'layout.css', 'theme.css')
      return snapshot
    }
    return { revisions, source, reverse, dispose }
  } catch (error) {
    dispose()
    throw error
  }
}
