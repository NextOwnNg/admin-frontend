import { http, HttpResponse, type RequestHandler } from 'msw'
import type { EndPromotionBody } from '@/lib/api/types/promotions'
import { apiBaseUrl } from '@/lib/env'
import { promotionsDb } from '@/mocks/db/promotions'
import { error } from '@/mocks/handlers/http'
import { idempotent } from '@/mocks/handlers/idempotent'
import { forbidden, hasRole, notFound, signedIn } from '@/mocks/handlers/viewer'

const API = `${apiBaseUrl}/admin`

/** Ending a promotion (design 2026-12-16 §7.3): administrators only; nothing is refunded */
export const promotionHandlers: RequestHandler[] = [
  http.post(`${API}/listings/:id/promotion/end`, async ({ params, request }) => {
    const auth = await signedIn()
    if ('failure' in auth) return auth.failure
    if (!hasRole(auth.viewer, 'administrator')) return forbidden()
    const id = String(params.id)
    const body = (await request.clone().json()) as Partial<EndPromotionBody>
    return idempotent(request, id, () => {
      const outcome = promotionsDb.end(id, body, auth.viewer, request.headers.get('Idempotency-Key'))
      if ('ok' in outcome) return HttpResponse.json(outcome.ok)
      if ('invalid' in outcome) {
        return error(422, 'VALIDATION_ERROR', 'Check the highlighted fields', { fieldErrors: outcome.invalid })
      }
      return outcome.failure === 'not_found'
        ? notFound()
        : error(409, 'CONFLICT', 'The promotion changed since it was read')
    })
  }),
]
