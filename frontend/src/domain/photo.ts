import { listRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'

export const MODULE = 'photo'
export const ENTITY = '现场照片'
export const NAME = '现场照片'
export const OPERATION_TERM = "记录照片"
export const FIELDS = ["拍摄对象", "拍摄时段", "照片序号", "登记编号", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["拍摄对象", "拍摄时段", "照片序号"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"记录照片": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}

// === 跨模块业务逻辑 ===

/** 获取拍摄对象关联的水质记录（消费者：photo→water） */
export function getWaterRecordsForPhotoSubject(subject: string): EntryRow[] {
  return listRows('water').filter((r) =>
    String(r['采样点位']).includes(subject) || String(r['附注'] || '').includes(subject)
  )
}

/** 获取拍摄对象关联的站点信息（消费者：photo→station） */
export function getStationForPhotoSubject(subject: string): EntryRow | null {
  const stations = listRows('station').filter((r) =>
    String(r['站点编号']).includes(subject) || String(r['所属流域']).includes(subject)
  )
  return stations.length > 0 ? stations[0] : null
}

/** 获取拍摄时段内的超标报警（消费者：photo→alert） */
export function getAlertsDuringPhotoTime(photoRow: EntryRow): EntryRow[] {
  const timeSlot = String(photoRow['拍摄时段'] || '')
  return listRows('alert').filter((r) =>
    String(r['附注'] || '').includes(timeSlot) || String(r['登记编号']).includes(timeSlot.substring(0, 4))
  )
}