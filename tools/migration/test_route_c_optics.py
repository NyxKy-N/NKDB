"""Deterministic checks for sampling boundaries. No production data."""
import unittest
from route_c_bench import paired, rank, stages, summarize


def observation():
    return dict(accepted=True,gaps=[1,19,37],keyToObserved=5,round=0,
                host=dict(visible=100,clockBefore=70,clockAfter=74,pageClock=24),
                events=[24,["save",30],["nk-save-aurora",True,35],100],
                timeline=dict(active=40,crest=75),timing=dict(mounted=34,firstFieldSubmit=69),
                startup=dict(frames=[2,18],arrivals=[3,19]),
                callbacks=[[26,27,None],[32,33,None],[36,37,0],[41,42,1],[80,82,900]],
                environment=dict(mode='full',theme='dark',focused=True),
                size=[1440,900],longTasks=[],task_ms=1,heap=50,listeners=4,nodes=10)


class OpticsReport(unittest.TestCase):
    def test_denominator_and_launch_alignment(self):
        report=summarize({0:observation(),1:dict(accepted=False)},3)
        self.assertEqual((report['succeeded'],report['failed'],report['missing']),(1,2,[2]))
        times=report['milestonesMs']
        self.assertEqual(times['launchToMount_clockBefore']['p95'],80)
        self.assertEqual(times['launchToMount_clockAfter']['p95'],84)
        self.assertIsNone(times['released']['p95'])
        self.assertEqual(report['intervals'],3)
        self.assertIsNone(report['displayPresentation'])

    def test_callback_boundary_is_separate_from_historical_window(self):
        windows=stages(observation())
        self.assertEqual(windows['beforeKey'],[16,8])
        self.assertEqual(windows['beforeObserver'],[6])
        self.assertEqual(windows['beforeClock'],[4])
        self.assertEqual(windows['beforeCrestWindow'],[5])
        self.assertEqual(windows['remaining'],[39])
        self.assertEqual(windows['allCallbacks'],[16,8,6,4,5,40])
        self.assertEqual(windows['allTimestamps'],[16,8,6,4,5,39])

    def test_pairing_preserves_mismatched_metadata_and_outliers(self):
        left,right=observation(),observation()
        right['size']=[720,450]
        self.assertEqual(paired({0:left},{0:right})['count'],0)
        right['size']=left['size']
        right['gaps']=[99,34]
        delta=paired({0:left},{0:right})['rounds'][0]
        self.assertEqual(delta['slowCount']['delta'],1)
        self.assertEqual(delta['slowMs']['delta'],96)
        self.assertEqual(delta['worst']['change'],'regressed')
        self.assertEqual(rank(list(range(1,11)),.95),10)


if __name__=='__main__':
    unittest.main()
