import { listRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'

export const MODULE = 'station'
export const ENTITY = '监测站点'
export const NAME = '监测站点'
export const OPERATION_TERM = "登记站点"
export const FIELDS = ["站点编号", "所属流域", "监测类型", "登记编号", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["站点编号", "所属流域", "监测类型"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"登记站点": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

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

/** 获取指定站点的所有水质记录（消费者：station→water） */
export function getWaterRecordsForStation(stationCode: string): EntryRow[] {
  const waterRows = listRows('water')
  return waterRows.filter((r) => String(r['采样点位']).includes(stationCode))
}

/** 获取指定站点的所有气体分析记录（消费者：station→air） */
export function getAirRecordsForStation(stationCode: string): EntryRow[] {
  const airRows = listRows('air')
  return airRows.filter((r) => String(r['监测点位']).includes(stationCode))
}

/** 获取指定站点的所有噪声监测记录（消费者：station→noise） */
export function getNoiseRecordsForStation(stationCode: string): EntryRow[] {
  const noiseRows = listRows('noise')
  return noiseRows.filter((r) => String(r['监测点位']).includes(stationCode))
}

/** 获取以站点为起点或终点的巡查路径（消费者：station→patrol） */
export function getPatrolPathsForStation(stationCode: string): EntryRow[] {
  const patrolRows = listRows('patrol')
  return patrolRows.filter(
    (r) => String(r['起点编号']).includes(stationCode) || String(r['终点编号']).includes(stationCode)
  )
}

/** 获取站点关联的超标报警汇总（消费者-转换者：station→water→alert） */
export function getAlertSummaryForStation(stationCode: string): { total: number; byProject: Record<string, number> } {
  const waterRecs = getWaterRecordsForStation(stationCode)
  const samplePoints = waterRecs.map((r) => String(r['采样点位']))
  const alertRows = listRows('alert')
  const related = alertRows.filter((a) =>
    samplePoints.some((sp) => String(a['监测项目']).includes(sp) || String(a['附注'] || '').includes(stationCode))
  )
  const byProject: Record<string, number> = {}
  for (const a of related) {
    const proj = String(a['监测项目'] || '未知')
    byProject[proj] = (byProject[proj] || 0) + 1
  }
  return { total: related.length, byProject }
}

/** 获取站点关联的设备清单（消费者：station→device） */
export function getDevicesForStation(stationCode: string): EntryRow[] {
  const deviceRows = listRows('device')
  return deviceRows.filter((r) => String(r['附注'] || '').includes(stationCode) || String(r['设备编号']).includes(stationCode.substring(0, 4)))
}

/** 站点综合业务快照（跨模块聚合） */
export function stationBusinessSnapshot(stationCode: string) {
  return {
    stationCode,
    waterRecords: getWaterRecordsForStation(stationCode).length,
    airRecords: getAirRecordsForStation(stationCode).length,
    noiseRecords: getNoiseRecordsForStation(stationCode).length,
    patrolPaths: getPatrolPathsForStation(stationCode).length,
    alertSummary: getAlertSummaryForStation(stationCode),
    devices: getDevicesForStation(stationCode).length,
  }
}