import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { apply } from '../index.js'

test('registered sprite tools cut local video and preserve pose heights', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'dsh-sprites-'))
  try {
    const skills = new Map()
    const tools = new Map()
    let mode = 'workspace-write'
    let credential
    apply({
      skills: { register: (skill) => skills.set(skill.name, skill) },
      tools: { register: (tool) => tools.set(tool.name, tool) },
      workingDirectory: { ensure: async () => cwd },
      sandboxPolicy: { resolve: () => ({ mode }) },
      credentials: { resolve: async () => credential },
      subprocess: {
        async spawn({ argv: [exe, ...args], ...options }) {
          assert.ok(isAbsolute(exe))
          assert.notEqual(options.cwd, cwd)
          let stdout = '', stderr = '', exitCode = 0
          try {
            const env = options.env && {
              ...process.env, ...options.env, HTTPS_PROXY: 'http://127.0.0.1:1', NO_PROXY: '',
            }
            stdout = execFileSync(exe, args, { cwd: options.cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
          } catch (error) {
            if (error.code === 'ENOENT') throw error
            stdout = error.stdout
            stderr = error.stderr
            exitCode = error.status
          }
          return {
            done: Promise.resolve({ exitCode }),
            collected: {
              stdout: { readFrom: () => ({ text: stdout, lossy: false }) },
              stderr: { readFrom: () => ({ text: stderr, lossy: false }) },
            },
          }
        },
      },
    })
    assert.deepEqual([...skills.keys()].sort(), ['h3-game-sprites', 'h3-video'])
    assert.deepEqual([...tools.keys()].sort(), ['build_atlas', 'sprite_cut', 'sprite_still'])
    const call = (name, args) => tools.get(name).execute(args, { agent: {}, signal: AbortSignal.timeout(30_000) })
    await assert.rejects(call('sprite_still', { prompt: 'test' }), /OPENROUTER_API_KEY/)
    credential = { value: 'test-key' }
    writeFileSync(join(cwd, 'existing.jpg'), 'keep')
    await assert.rejects(call('sprite_still', { prompt: 'test', out: 'existing' }), /already exists/)
    await assert.rejects(call('sprite_still', { prompt: 'test', ref: 'existing.jpg' }), /PNG or JPEG/)
    await assert.rejects(call('build_atlas', { spritesDir: '.', outJson: 'atlas.json', moves: ['../idle'], ref: 'idle' }), /move/i)
    mode = 'read-only'
    await assert.rejects(call('sprite_cut', { video: 'clip.mp4', out: 'idle' }), /read-only/)
    mode = 'workspace-write'
    const punch = fileURLToPath(new URL('./fixtures/punch.gif', import.meta.url))
    const ffmpeg = (args) => execFileSync('ffmpeg', ['-nostdin', '-loglevel', 'error', ...args], { cwd })
    ffmpeg([
      '-f', 'lavfi', '-i', 'color=c=magenta:s=160x160:r=24:d=6',
      '-i', punch, '-filter_complex', '[1:v]scale=112:-2,format=rgba,colorkey=0x181A20:0.15:0[fg];[0:v][fg]overlay=(W-w)/2:H-h:shortest=1',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', 'punch.mp4',
    ])
    for (const [name, y, height] of [['idle', 42, 72], ['crouch', 74, 40]]) {
      ffmpeg(['-f', 'lavfi', '-i', `color=c=magenta:s=160x160:r=24:d=1,drawbox=46:${y}:48:${height}:cyan:t=fill`,
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', `${name}.mp4`])
      await call('sprite_cut', { video: `${name}.mp4`, out: name })
    }
    const cut = await call('sprite_cut', { video: 'punch.mp4', out: 'punch', frames: 12 })
    assert.equal(cut.summary.picked.length, 12, JSON.stringify(cut.summary))
    for (const metric of ['worst_bg_purity', 'loop_diff', 'baseline_drift_px']) {
      assert.equal(typeof cut.summary[metric], 'number')
    }
    assert.ok(existsSync(join(cut.keyed, 'f0001.png')))
    assert.ok(existsSync(cut.strip))
    assert.ok(existsSync(cut.report))
    await assert.rejects(call('sprite_cut', { video: 'punch.mp4', out: 'punch' }), /exist/i)
    const cycle = await call('sprite_cut', { video: 'punch.mp4', out: 'loop', frames: 8, loop: true })
    const { i, j } = cycle.summary.loop
    const duration = Number(execFileSync(process.platform === 'win32' ? 'python' : 'python3', ['-I', '-c',
      'from PIL import Image, ImageSequence; import sys; print(sum(f.info["duration"] for f in ImageSequence.Iterator(Image.open(sys.argv[1]))))',
      cycle.animation], { encoding: 'utf8' }))
    assert.ok(Math.abs(duration - (j - i) * 1000 / 24) <= 10 * cycle.summary.picked.length)
    const args = { spritesDir: '.', outJson: 'atlas.json', moves: ['idle', 'crouch'], ref: 'idle', height: 100 }
    const atlas = await call('build_atlas', args)
    assert.equal(atlas.heights.idle.max, 100)
    assert.ok(atlas.heights.crouch.max < atlas.heights.idle.min)
    assert.ok(JSON.parse(readFileSync(atlas.atlas, 'utf8')).crouch.length)
    await assert.rejects(call('build_atlas', args), /exist/i)
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})
