import { readFileSync, readdirSync } from 'node:fs'
import { constants } from 'node:fs'
import { access, link, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, stat } from 'node:fs/promises'
import { basename, delimiter, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

export const name = 'dsh-sprites'
export const inject = ['skills', 'tools', 'subprocess', 'workingDirectory', 'credentials', 'sandboxPolicy']

const skillsRoot = fileURLToPath(new URL('./skills/', import.meta.url))
const scripts = join(skillsRoot, 'h3-game-sprites', 'scripts')
const python = process.platform === 'win32' ? 'python' : 'python3'

const text = { type: 'string' }
const integer = { type: 'integer' }
const boolean = { type: 'boolean' }
const moveNames = { type: 'array', items: text }
const objectSchema = (properties, required) => ({
  type: 'object', properties, required, additionalProperties: false,
})

function requireText(value, field) {
  if (typeof value !== 'string' || !value.trim() || value.includes('\0')) {
    throw new Error(`${field} must be a non-empty string`)
  }
  return value
}

function positiveInteger(value, field) {
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(`${field} must be a positive integer`)
  return String(value)
}

function moveName(value) {
  if (typeof value !== 'string' || !/^[a-z0-9][a-z0-9_-]*$/i.test(value)) {
    throw new Error('Move names must use letters, digits, hyphens or underscores and start with a letter or digit')
  }
  return value
}

function isInside(cwd, path) {
  const rel = relative(cwd, path)
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`)
}

function insideWorkspace(cwd, path) {
  if (!isInside(cwd, path)) throw new Error('Sprite paths must stay inside the session workspace')
  return path
}

async function trustedExecutable(program, cwd) {
  const filename = process.platform === 'win32' ? `${program}.exe` : program
  for (const entry of (process.env.PATH ?? '').split(delimiter)) {
    if (!isAbsolute(entry)) continue
    const candidate = join(entry, filename)
    if (isInside(cwd, candidate)) continue
    try {
      if (isInside(cwd, await realpath(candidate)) || !(await stat(candidate)).isFile()) continue
      await access(candidate, constants.X_OK)
      return candidate
    } catch (error) {
      if (!['ENOENT', 'EACCES', 'EPERM', 'ENOTDIR'].includes(error.code)) throw error
    }
  }
  throw new Error(`Add ${program} to the DSH host's PATH outside the session workspace and restart DSH`)
}

async function inputPath(cwd, value, kind) {
  const path = insideWorkspace(cwd, await realpath(insideWorkspace(cwd, resolve(cwd, requireText(value, 'Path')))))
  const info = await stat(path)
  if (kind === 'file' ? !info.isFile() : !info.isDirectory()) throw new Error(`Expected a ${kind}: ${path}`)
  return path
}

async function outputPath(cwd, value) {
  const path = insideWorkspace(cwd, resolve(cwd, requireText(value, 'Output path')))
  if (path === cwd || (process.platform === 'win32' && /[<>:"|?*]|[. ]$|^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(basename(path)))) {
    throw new Error('Choose a new output path inside the session workspace')
  }
  return join(await inputPath(cwd, dirname(path), 'directory'), basename(path))
}

async function requireNewFile(path) {
  try {
    await lstat(path)
  } catch (error) {
    if (error.code === 'ENOENT') return
    throw error
  }
  throw new Error(`Output already exists: ${path}`)
}

async function run(ctx, exec, cwd, argv, env) {
  const handle = await ctx.subprocess.spawn({
    argv, cwd, env, signal: exec.signal, graceMs: 500,
    stdio: { stdin: 'ignore', stdout: { maxBytes: 32_768 }, stderr: { maxBytes: 2048 } },
  })
  const { exitCode } = await handle.done
  exec.signal.throwIfAborted()
  const stderr = handle.collected.stderr.readFrom(0).text.trim()
  if (exitCode !== 0) throw new Error(`${basename(argv[0])} failed (${exitCode ?? 'terminated'}): ${stderr}`)
  const stdout = handle.collected.stdout.readFrom(0)
  if (stdout.lossy) throw new Error(`${basename(argv[0])} output was truncated`)
  return stdout.text.trim()
}

async function imagePython(ctx, exec, cwd) {
  const executable = await trustedExecutable(python, cwd)
  try {
    await run(ctx, exec, dirname(executable), [executable, '-I', '-c', 'import PIL, numpy'])
  } catch (error) {
    exec.signal.throwIfAborted()
    throw new Error(`Install Python 3 with Pillow and NumPy (${executable} -m pip install Pillow numpy). ${error.message}`)
  }
  return executable
}

function runScript(ctx, exec, executable, script, args, env) {
  return run(ctx, exec, dirname(executable), [executable, '-I', '-X', 'utf8', join(scripts, script), ...args], env)
}

async function publishFile(out, generate) {
  const temporary = await mkdtemp(join(dirname(out), '.dsh-sprites-'))
  try {
    const { target, source, ...result } = await generate(join(temporary, basename(out)))
    // Linking publishes the complete file and fails if another call already created the target.
    await link(source, target)
    return result
  } finally {
    await rm(temporary, { recursive: true, force: true })
  }
}

export function apply(ctx) {
  for (const entry of readdirSync(skillsRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const dir = join(skillsRoot, entry.name)
    const [, header, body] = readFileSync(join(dir, 'SKILL.md'), 'utf8').split(/^---\r?$/m)
    const description = /^description: (.+)$/m.exec(header)[1]
    ctx.skills.register({
      name: entry.name, description, source: name,
      content: `> Bundled files: \`${dir}\`\n\n${body.trim()}`,
      invocation: { modelInvocable: true, userInvocable: true },
    })
  }

  function register(toolName, description, parameters, required, result, execute, timeoutMs = 180_000) {
    ctx.tools.register({
      name: toolName, description, timeoutMs, parameters: objectSchema(parameters, required),
      output: {
        schema: result,
        render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
      },
      async execute(args, exec) {
        if (!exec.agent) throw new Error('Sprite tools require an active session workspace')
        const { mode } = ctx.sandboxPolicy.resolve({ session: exec.agent.session })
        if (mode !== 'workspace-write' && mode !== 'danger-full-access') throw new Error('Sprite tools are unavailable in read-only mode')
        const cwd = await realpath(await ctx.workingDirectory.ensure(exec.agent, exec.signal))
        return execute(args, exec, cwd)
      },
    })
  }

  register('sprite_cut', 'Cut a local chroma-keyed video into transparent frames, a strip and a quality report. Output directory must be new.',
    { video: text, out: text, frames: integer, loop: boolean }, ['video', 'out'],
    objectSchema({ keyed: text, strip: text, preview: text, animation: text, report: text, summary: { type: 'object' } },
      ['keyed', 'strip', 'preview', 'animation', 'report', 'summary']),
    async ({ video, out, frames = 12, loop = false }, exec, cwd) => {
      const count = positiveInteger(frames, 'frames')
      if (typeof loop !== 'boolean') throw new Error('loop must be a boolean')
      const input = await inputPath(cwd, video, 'file')
      const output = await outputPath(cwd, out)
      const ffmpeg = await trustedExecutable('ffmpeg', cwd)
      const executable = await imagePython(ctx, exec, cwd)
      await mkdir(output)
      const summary = JSON.parse(await runScript(ctx, exec, executable, 'sprite_cut.py',
        ['--ffmpeg', ffmpeg, '--frames', count, ...(loop ? ['--loop'] : []), '--', input, output]))
      return {
        summary, keyed: join(output, 'keyed'), strip: join(output, 'strip.png'),
        preview: join(output, 'strip_preview.jpg'), animation: join(output, 'anim.gif'), report: join(output, 'report.json'),
      }
    })

  register('build_atlas', 'Build a sprite atlas and report heights at a shared scale. Supply move directories created by sprite_cut and a new JSON path.',
    { spritesDir: text, outJson: text, moves: moveNames, ref: text, height: integer }, ['spritesDir', 'outJson', 'moves', 'ref'],
    objectSchema({ atlas: text, heights: { type: 'object' } }, ['atlas', 'heights']),
    async ({ spritesDir, outJson, moves, ref, height = 340 }, exec, cwd) => {
      if (!Array.isArray(moves) || !moves.length) throw new Error('moves must be a non-empty array')
      const names = moves.map(moveName)
      const reference = moveName(ref)
      const size = positiveInteger(height, 'height')
      const root = await inputPath(cwd, spritesDir, 'directory')
      const out = await outputPath(cwd, outJson)
      await requireNewFile(out)
      for (const move of new Set([...names, reference])) {
        const dir = await inputPath(cwd, join(root, move), 'directory')
        await inputPath(cwd, join(dir, 'report.json'), 'file')
        const keyed = await inputPath(cwd, join(dir, 'keyed'), 'directory')
        for (const file of await readdir(keyed)) {
          if (/^f-?\d+\.png$/.test(file)) await inputPath(cwd, join(keyed, file), 'file')
        }
      }
      const executable = await imagePython(ctx, exec, cwd)
      return publishFile(out, async (tmp) => {
        await runScript(ctx, exec, executable, 'build_atlas.py',
          ['--moves', names.join(','), '--ref', reference, '--height', size, '--', root, tmp])
        const atlas = JSON.parse(await readFile(tmp, { encoding: 'utf8', signal: exec.signal }))
        const heights = Object.fromEntries(Object.entries(atlas).map(([move, frames]) => [
          move, { min: Math.min(...frames.map((frame) => frame.h)), max: Math.max(...frames.map((frame) => frame.h)) },
        ]))
        return { target: out, source: tmp, atlas: out, heights }
      })
    })

  register('sprite_still', 'Generate a paid OpenRouter sprite still with an optional reference image. Call only when the user requests paid generation.',
    { prompt: text, out: text, ref: text }, ['prompt'],
    objectSchema({ image: text }, ['image']),
    async ({ prompt, out = 'sprite-still', ref }, exec, cwd) => {
      const message = requireText(prompt, 'prompt')
      const key = (await ctx.credentials.resolve('OPENROUTER_API_KEY'))?.value
      if (!key) throw new Error('Set OPENROUTER_API_KEY in DSH credentials to generate a still')
      const target = await outputPath(cwd, out)
      const options = ref === undefined ? [] : ['--ref', await inputPath(cwd, ref, 'file')]
      if (extname(target)) throw new Error('Give an output stem without an extension so the script can match the image format')
      await requireNewFile(target + '.jpg')
      await requireNewFile(target + '.png')
      const executable = await trustedExecutable(python, cwd)
      return publishFile(target, async (tmp) => {
        const stdout = await runScript(ctx, exec, executable, 'gen_still.py', [...options, '--', message, tmp], { OPENROUTER_API_KEY: key })
        const source = stdout.slice('wrote '.length)
        const extension = extname(source)
        if (!stdout.startsWith('wrote ') || !['.jpg', '.png'].includes(extension) || source !== tmp + extension) {
          throw new Error('Still generator did not return an output image')
        }
        const image = target + extension
        return { target: image, source, image }
      })
    }, 600_000)
}
