'use strict'
const {copyFileSync} = require('node:fs')
const {join} = require('node:path')
copyFileSync(join(__dirname, '../../desktop/build/icon.png'),join(__dirname, 'icon.png'))
