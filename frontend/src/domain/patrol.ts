import { listRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'

export const MODULE = 'patrol'
export const ENTITY = '巡查路径'
export const NAME = '巡查路径'
export const OPERATION_TERM = "登记路径"
export const FIELDS = ["起点编号", "终点编号", "路径长度", "登记编号", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["起点编号", "终点编号", "路径长度"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"登记路径": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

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

/** 获取巡查路径经过的站点编号列表 */
export function getStationsOnPatrolPath(patrolRow: EntryRow): string[] {
  const start = String(patrolRow['起点编号'] || '')
  const end = String(patrolRow['终点编号'] || '')
  const stationRows = listRows('station')
  const codes = new Set<string>()
  for (const st of stationRows) {
    const code = String(st['站点编号'] || '')
    if (!code) continue
    // 站点编号在路径起终点编码范围内即视为经过
    const codeNum = parseInt(code.replace(/\D/g, ''), 10) || 0
    const startNum = parseInt(start.replace(/\D/g, ''), 10) || 0
    const endNum = parseInt(end.replace(/\D/g, ''), 10) || 0
    if (codeNum >= Math.min(startNum, endNum) && codeNum <= Math.max(startNum, endNum)) {
      codes.add(code)
    }
  }
  return [...codes]
}

/** 获取巡查路径覆盖的所有监测数据概览（消费者-转换者：patrol→water/air/noise） */
export function patrolCoverageReport(patrolRow: EntryRow) {
  const stations = getStationsOnPatrolPath(patrolRow)
  let waterCount = 0, airCount = 0, noiseCount = 0
  const waterRows = listRows('water')
  const airRows = listRows('air')
  const noiseRows = listRows('noise')

  for (const code of stations) {
    waterCount += waterRows.filter((r) => String(r['采样点位']).includes(code)).length
    airCount += airRows.filter((r) => String(r['监测点位']).includes(code)).length
    noiseCount += noiseRows.filter((r) => String(r['监测点位']).includes(code)).length
  }
  return { stations, waterCount, airCount, noiseCount, totalDataPoints: waterCount + airCount + noiseCount }
}

/** 获取巡查路径关联的现场照片（消费者：patrol→photo） */
export function getPhotosForPatrol(patrolRow: EntryRow): EntryRow[] {
  const stations = getStationsOnPatrolPath(patrolRow)
  const photoRows = listRows('photo')
  return photoRows.filter((p) =>
    stations.some((code) => String(p['拍摄对象']).includes(code))
  )
}