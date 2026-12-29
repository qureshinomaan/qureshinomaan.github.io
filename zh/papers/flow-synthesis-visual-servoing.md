---
layout: "paper-local"
lang: "zh"
paper: "flow-synthesis-visual-servoing"
order: 7
permalink: "/zh/papers/flow-synthesis-visual-servoing/"
title: "基于光流合成的视觉伺服：无人机在高楼之间的单目避障"
breaks: "基于光流合成的|视觉伺服：|无人机在高楼之间的|单目避障"
description: "只用一个普通相机，让小型无人机绕开高楼。方法先找出挡在航线上的楼，再合成一幅能把它推出画面的光流，由视觉伺服控制器飞出这样的光流。IEEE CASE 2022。"
keywords:
- "无人机避障"
- "单目避障"
- "光流"
- "视觉伺服"
- "微型飞行器"
- "MAV"
- "高楼"
- "无深度相机"
share_image: "/cubes/flow-synthesis-share.jpg"
last_modified_at: "2026-12-29"
alt: "黄昏时分的立方体城市。一架小无人机在亮着灯的高楼之间飞行。挡在前面的那座楼发出青绿色的光，上面的条纹表示它该往哪边离开画面。金色圆环标出目标"
use_title: "用在你的无人机上"
text: "<code>Avoid</code> 根据一个普通相机的画面，告诉无人机该以多快的速度往哪里飞。它在挡路的物体上画出能把它推到一边的光流，然后让无人机飞出这样的光流。不需要深度相机，不需要地图，也不需要训练。它是 <a href=\"/zh/rtvs/\">rtvs</a> 工具包的一部分。"
code: |-
  from rtvs import Avoid, Camera, toward

  camera = Camera.from_fov((640, 480), 80)
  # 最快 8 m/s 和 0.6 rad/s
  avoid = Avoid(camera, top=(8, 0.6))

  while flying:
      goal = toward(here, there, heading)
      send_speeds(avoid(look(), goal))
tested: "在 60 座从未见过的仿真城市里，它到达了 59 次，一次都没有撞。直线飞行每次都撞；“避开画面里移动更快的一侧”这条简单规则只到达了 29 次。<code>rtvs demo city</code> 不用无人机也能看到一次飞行。目前只在仿真中测试过：请先在仿真器里试，实飞时要有飞手随时接管。"
ask: "请阅读 https://qureshinomaan.github.io/zh/rtvs/guide.txt ，安装 rtvs，运行 rtvs demo city 并把影片给我看。然后写出用 Avoid 控制我的无人机的循环。"
film: "影片是 <code>Avoid</code> 在仿真城市里的一次真实运行：52 秒的飞行压缩成 12 秒，离楼始终不少于 6 米。"
faq:
- q: "只有一个相机，无人机怎样避开高楼？"
  a: "靠光流。论文先找出挡路的楼，画出能把它推到画面一侧的光流，再让视觉伺服控制器飞出这样的光流。Python 里可以用 rtvs 工具包的 Avoid。"
- q: "没有深度相机，怎么知道障碍物有多远？"
  a: "无人机前进时，近处的东西在画面里移动得更快，知道自己的速度就能换算出距离。悬停时没有光流，所以 Avoid 起步很慢，动起来以后再加速。最好把无人机的真实速度传给它。"
- q: "它有哪些局限？"
  a: "它看不见没有纹理的墙和电线这类细小的东西，并且只在同一高度飞行。请先在仿真器里试，并安排一位可以随时接管的飞手。"
---
