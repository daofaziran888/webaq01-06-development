import { listRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'

export const MODULE = 'sediment'
export const ENTITY = '底泥记录'
export const NAME = '底泥记录'
export const OPERATION_TERM = "记录底泥"
export const FIELDS = ["断面编号", "泥层厚度", "有机质值", "登记编号", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["断面编号", "泥层厚度", "有机质值"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"记录底泥": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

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

// 泥层厚度异常阈值（cm）
export const SEDIMENT_THICKNESS_HIGH = 50

/** 检查底泥记录泥层厚度是否异常 */
export function isSedimentThicknessHigh(row: EntryRow): boolean {
  const thickness = parseFloat(String(row['泥层厚度'] || '0'))
  return !isNaN(thickness) && thickness > SEDIMENT_THICKNESS_HIGH
}

/** 获取断面关联的流量测定（消费者：sediment→flow） */
export function getFlowForSedimentSection(sectionCode: string): EntryRow[] {
  return listRows('flow').filter((r) =>
    String(r['断面编号']).includes(sectionCode.substring(0, 5))
  )
}

/** 获取断面关联的土壤检测（消费者：sediment→soil） */
export function getSoilForSedimentSection(sectionCode: string): EntryRow[] {
  return listRows('soil').filter((r) =>
    String(r['采样编号']).includes(sectionCode.substring(0, 5))
  )
}

/** 底泥-流量联合趋势（消费者-转换者：sediment+flow 聚合） */
export function sedimentFlowJointTrend(sectionCode: string) {
  const sedimentRecs = listRows('sediment').filter((r) => String(r['断面编号']).includes(sectionCode) && r.status === '已确认')
  const flowRecs = getFlowForSedimentSection(sectionCode).filter((r) => r.status === '已确认')

  let avgThickness = 0, avgOrganic = 0, validSed = 0
  for (const r of sedimentRecs) {
    const t = parseFloat(String(r['泥层厚度'] || 'NaN'))
    const o = parseFloat(String(r['有机质值'] || 'NaN'))
    if (!isNaN(t)) { avgThickness += t; validSed++ }
    if (!isNaN(o)) avgOrganic += o
  }

  return {
    sectionCode,
    sedimentRecords: sedimentRecs.length,
    avgThickness: validSed > 0 ? avgThickness / validSed : 0,
    avgOrganicValue: sedimentRecs.length > 0 ? avgOrganic / sedimentRecs.length : 0,
    flowRecords: flowRecs.length,
  }
}