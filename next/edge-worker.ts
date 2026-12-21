import {rasterWorker} from './edge-raster'
import {stemPass} from './stem-pass'
import type {Job} from './edges'

const draw=rasterWorker(undefined,stemPass)
self.onmessage=({data}:MessageEvent<Job>)=>draw(data)
