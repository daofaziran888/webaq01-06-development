import { listRows, saveRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'

export const MODULE = 'flow'
export const ENTITY = '流量测定'
export const NAME = '流量测定'
export const OPERATION_TERM = "测定流量"
export const FIELDS = ["断面编号", "流速读数", "过流面积", "登记编号", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["断面编号", "流速读数", "过流面积"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"测定流量": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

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

/** 计算断面实际流量（流速×过流面积，转换者：flow值转换） */
export function calculateFlowRate(flowRow: EntryRow): number | null {
  const velocity = parseFloat(String(flowRow['流速读数'] || 'NaN'))
  const area = parseFloat(String(flowRow['过流面积'] || 'NaN'))
  if (isNaN(velocity) || isNaN(area)) return null
  return velocity * area
}

/** 获取断面关联的水质记录（消费者：flow→water） */
export function getWaterRecordsForSection(sectionCode: string): EntryRow[] {
  return listRows('water').filter((r) =>
    String(r['采样点位']).includes(sectionCode.substring(0, 5))
  )
}

/** 获取断面关联的底泥记录（消费者：flow→sediment） */
export function getSedimentRecordsForSection(sectionCode: string): EntryRow[] {
  return listRows('sediment').filter((r) =>
    String(r['断面编号']).includes(sectionCode.substring(0, 5))
  )
}

/** 流量确认时生成月报统计贡献（写入者：flow→monthly 数据中转） */
export function flowContributionToMonthly(sectionCode: string): { sectionCode: string; flowRate: number | null; dataPoints: number } {
  const flows = listRows('flow').filter((r) =>
    String(r['断面编号']).includes(sectionCode) && r.status === '已确认'
  )
  let sumRate = 0, count = 0
  for (const f of flows) {
    const rate = calculateFlowRate(f)
    if (rate !== null) { sumRate += rate; count++ }
  }
  return {
    sectionCode,
    flowRate: count > 0 ? sumRate / count : null,
    dataPoints: flows.length,
  }
}

/** 断面综合监测快照（消费者-转换者：flow→water/sediment 聚合） */
export function sectionMonitoringSnapshot(sectionCode: string) {
  const flows = listRows('flow').filter((r) => String(r['断面编号']).includes(sectionCode))
  const waterCount = getWaterRecordsForSection(sectionCode).length
  const sedimentCount = getSedimentRecordsForSection(sectionCode).length
  const rates = flows.map(calculateFlowRate).filter((r): r is number => r !== null)
  return {
    sectionCode,
    flowRecords: flows.length,
    confirmedFlows: flows.filter((r) => r.status === '已确认').length,
    avgFlowRate: rates.length > 0 ? rates.reduce((a, b) => a + b, 0) / rates.length : 0,
    waterRecords: waterCount,
    sedimentRecords: sedimentCount,
  }
}