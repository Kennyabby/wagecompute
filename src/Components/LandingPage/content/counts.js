/* Counts quoted on the public pages, read from the catalogue files so the
   copy cannot fall behind when a module or an industry is added. Before
   this, "nineteen modules" was typed into a dozen places and went stale. */
import PRODUCTS from './products'
import { INDUSTRIES } from './industries'

/** Modules sold as modules. Epsilon is priced per seat, so it is not one. */
export const MODULE_COUNT = PRODUCTS.filter((p) => !p.perSeat).length
export const FREE_COUNT = PRODUCTS.filter((p) => p.tier === 'free').length
export const INDUSTRY_COUNT = INDUSTRIES.length
export const TRIAL_DAYS = 14

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen',
  'twenty', 'twenty-one', 'twenty-two', 'twenty-three', 'twenty-four', 'twenty-five']

/** 20 -> 'twenty'. Falls back to digits past the table. */
export const inWords = (n) => WORDS[n] || String(n)
export const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1)
