---
layout: "paper-local"
lang: "zh"
paper: "disentangling-planning-and-control"
order: 4
permalink: "/zh/papers/disentangling-planning-and-control/"
title: "桌面非抓取操作：把规划和控制分开"
breaks: "桌面非抓取操作：|把规划和控制分开"
description: "不抓取，靠敲击把桌上的物体推到目标位置。能看到整个场景的 A* 规划器负责绕开障碍，只看物体的强化学习控制器负责每一次敲击，换了场景也不需要新的控制器。IEEE CASE 2023。"
keywords:
- "非抓取操作"
- "推物体"
- "敲击推动"
- "桌面操作"
- "A* 规划"
- "强化学习"
- "机械臂"
- "路径规划"
share_image: "/cubes/disentangling-share.jpg"
last_modified_at: "2026-12-29"
alt: "黄昏时分的立方体露台，机械臂站在圆桌中央。彩色光表示在每个位置该往哪边绕开花盆。机械臂敲击白色圆片，圆片从一个金色圆环滑到下一个"
use_title: "用在你的机器人上"
text: "<code>Push</code> 告诉机器人敲哪里、往哪个方向、用多快的速度。规划器看整个场景，找出绕开障碍物的路；控制器只看物体，从每一次敲击中学习它会滑多远。它是 <a href=\"/zh/tablework/\">tablework</a> 工具包的一部分。"
code: |-
  from tablework import Push

  # 单位是米：目标的 x, y，
  # 以及每个障碍物的 x, y 和半径
  push = Push(goal=(0.60, 0.30),
              obstacles=[(0.50, 0.00, 0.05)])

  while (s := push(where_is_it())):
      strike(s.start, s.direction,
             s.speed, s.through)
tested: "在 200 张直线路径被挡住的仿真桌面上，它每次都到达目标，没有碰到任何东西，通常敲 4 下，误差 5 毫米。每次的摩擦和重量都不同，也没有人告诉它。如果不从敲击中学习，只能成功 125 次；直接朝目标敲，只成功 10 次。论文用强化学习训练控制器，这里的控制器只有两个数，当场学会。它还没有控制过真机。"
ask: "请阅读 https://qureshinomaan.github.io/zh/tablework/guide.txt ，安装 tablework，运行 tablework demo push 并把图片给我看。然后写好把 Push 接到我的机器人上的两个函数。"
film: "影片是 <code>Push</code> 在仿真桌面上的一次真实运行，机械臂的关节角是为影片另外计算的。房间取自 Stephane Agullo 的<a href=\"https://superspl.at/view?id=cdcec084\">高斯泼溅公寓</a>（<a href=\"https://creativecommons.org/licenses/by/4.0/\">CC BY 4.0</a>）。机器人模型来自 MuJoCo Menagerie。"
faq:
- q: "机器人不抓取，怎样把物体绕过障碍推到目标？"
  a: "把问题分成两半。能看到整个场景的规划器找出绕开障碍的路，只看物体的控制器把它从一个路标敲到下一个路标。这样换了场景也不需要新的控制器。Python 里可以用 tablework 的 Push，它从自己的敲击中学习物体会滑多远。"
- q: "什么时候该推，而不是抓？"
  a: "物体太宽、太扁，或者被别的东西挡住，夹爪够不到的时候。"
- q: "需要知道摩擦系数和重量吗？"
  a: "不需要。每敲一次，它就看物体停在哪里并修正自己。即使相机误差有 3 毫米、敲击速度偏差 5%，仿真中 200 次仍有 195 次成功。"
---
