import {describe,expect,it} from 'vitest'
import {phoneOnly,phoneDestination,type FormInfo} from '../phone-policy'

describe('device categories do not depend on window size',()=>{
  const android='Mozilla/5.0 (Linux; Android 13; K) AppleWebKit/537.36 Mobile Safari/537.36'
  const cases:[FormInfo,boolean][]=[
    [{ua:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'},true],
    [{ua:android,mobile:true,model:'Pixel 9'},true],
    [{ua:android,mobile:true,forms:['Desktop']},true],
    [{ua:android,mobile:true,forms:['Desktop','Foldable']},false],
    [{ua:android,mobile:true,forms:['Desktop'],model:'SM-F946B'},false],
    [{ua:'Mozilla/5.0 (Windows NT 10.0)',mobile:false,forms:['Desktop']},false],
    [{ua:'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'},false],
    [{ua:'Mozilla/5.0 (iPad; CPU OS 16_2 like Mac OS X) Mobile/15E148'},false],
    [{ua:'Mozilla/5.0 (Macintosh; Intel Mac OS X) Mobile/15E148'},false],
    [{ua:'Mozilla/5.0 (Linux; Android 13; K) Safari/537.36',mobile:false},false],
    [{ua:android,mobile:true,forms:['Mobile','Tablet']},false],
    [{ua:android,mobile:true,forms:['Mobile','Foldable']},false],
    [{ua:android,mobile:true,folded:true},false],
    ...['SM-F946B','SM-F731U','Pixel 9 Pro Fold','OnePlus Open','OPPO Find N3',
      'Surface Duo','SM-X810','OPPO Find N','HONOR Magic V','HONOR Magic Vs',
      'HUAWEI MatePad Pro','Lenovo Tab P12','Samsung Galaxy Tab S9','HUAWEI Pura X',
      'HUAWEI P50 Pocket','HUAWEI Pocket S','HUAWEI Pocket 2'].map(model=>
      [{ua:android,mobile:true,model},false] as [FormInfo,boolean]),
    ...['OPPO Find Neo','HONOR Magic View','HUAWEI Mate 60','Samsung Galaxy S24',
      'Lenovo Tabbed','Tab','Find N','Magic V','Galaxy Pocket S5300','Pura Xtreme'].map(model=>
      [{ua:android,mobile:true,model},true] as [FormInfo,boolean]),
    [{ua:'Mozilla/5.0 (Linux; Android 13; HONOR Magic V Build/123) Mobile Safari/537.36'},false]
  ]
  it.each(cases)('classifies %j', (info,expected)=>expect(phoneOnly(info)).toBe(expected))
  it('only admits home or login and never enables authentication in Exam',()=>{
    for(const path of ['#/tools/er','#/tools/ra','#/tools/translater','#/tools/noer','#/tools/projects',
      '#/devices','#/account','#/tools/settings','#/tools/er?join=fixture','#/changelog','#/login']){
      expect(phoneDestination(path,false)).toBe('#/login')
      expect(phoneDestination(path,true)).toBe('#/')
    }
    for(const path of ['','#/','#/classic'])expect(phoneDestination(path,false)).toBe('#/')
  })
})
