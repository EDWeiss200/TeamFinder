import { request } from './client.js'

/** Загрузка изображения (аватар, баннер, обложка). Возвращает { url }. */
export function uploadImage(file) {
  const data = new FormData()
  data.append('file', file)
  return request('/upload/image', { method: 'POST', formData: data })
}
