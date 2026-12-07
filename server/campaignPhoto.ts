import sharp from 'sharp'
import { readJsonObject } from './requestBody'
import { ApiError } from './store'
import { campaignPhotoLimit } from '../src/domain/campaigns'

export async function readCampaignInput(req: Request) {
  if (!(req.headers.get('content-type') ?? '').startsWith('multipart/form-data')) {
    return { fields: await readJsonObject(req, 'Envie os dados da campanha.'), photo: null }
  }
  let form: FormData
  try { form = await req.formData() } catch { throw new ApiError(400, 'Não foi possível ler a foto. Selecione o arquivo novamente.') }
  const fields: Record<string, unknown> = {}
  for (const key of ['id','title','place','category','description','goal']) fields[key] = form.get(key)
  fields.goal = Number(fields.goal)
  return { fields, photo: await readPhoto(form.get('photo'), 1600, 1200) }
}

export async function readPhoto(file: FormDataEntryValue | null, width: number, height: number) {
  if (!file || file instanceof File && !file.size) return null
  if (!(file instanceof File) || !['image/jpeg','image/png','image/webp'].includes(file.type)) {
    throw new ApiError(400, 'Escolha uma foto JPG, PNG ou WebP.')
  }
  if (file.size > campaignPhotoLimit) throw new ApiError(400, 'A foto deve ter no máximo 5 MB.')
  let photo: Buffer
  try {
    const image = sharp(await file.arrayBuffer(), { limitInputPixels: 25_000_000, animated: false })
    if (!['jpeg','png','webp'].includes((await image.metadata()).format ?? '')) throw new Error('Unsupported image')
    photo = await image.rotate().resize({ width, height, fit:'inside', withoutEnlargement:true })
      .webp({quality:80}).toBuffer()
  } catch { throw new ApiError(400, 'Não conseguimos abrir essa foto. Escolha outro arquivo JPG, PNG ou WebP.') }
  return photo
}
