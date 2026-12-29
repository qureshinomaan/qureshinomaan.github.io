---
layout: "paper-local"
lang: "zh"
paper: "rtvs"
order: 9
permalink: "/zh/papers/rtvs/"
title: "RTVS：用于实时视觉伺服的轻量级可微 MPC 框架"
breaks: "RTVS：|用于实时视觉伺服的|轻量级可微 |MPC 框架"
description: "RTVS 让机器人一直移动，直到相机看到你想要的画面。它预测每一种相机运动会产生怎样的光流，再选出通向目标图像的那一种，在仿真中连同光流计算达到 10.52 Hz。IROS 2021。"
keywords:
- "视觉伺服"
- "实时视觉伺服"
- "光流"
- "交互矩阵"
- "图像雅可比"
- "手眼标定"
- "眼在手上"
- "模型预测控制"
- "MPC"
- "机械臂"
- "无人机"
- "IBVS"
share_image: "/images/rtvs-share.jpg"
last_modified_at: "2026-12-29"
alt: "黄昏时分的三个立方体房间。calibrate：客厅里的机械臂做一个小动作，相机把一种颜色的光投到墙上。Flow：露台上的机器狗用光流的颜色照亮沙发。Servo：花园里的无人机飞向金色方框"
use_title: "用在你的机器人上"
text: "<code>rtvs</code> 是一个小巧的 Python 工具包，控制器以外需要的东西也都准备好了。<code>calibrate</code> 让机器人做六个小动作，就能弄清相机是怎么装在机器人上的，不需要标定板。<code>Flow</code> 计算光流，不需要显卡。<code>Servo</code> 移动机器人，直到相机看到目标，也就是影片里的金色方框。"
code: |-
  from rtvs import Servo, calibrate

  # 机器人动的时候，相机往哪边走？
  setup = calibrate(move, look)

  # 走到拍下这张目标图像的地方
  servo = Servo(goal_picture, setup)
  while not servo.done:
      send_speeds(servo(look()))
tested: "你只需要写两个函数：<code>look()</code> 返回相机画面，<code>move(step)</code> 让机器人走一小步。不需要深度相机，也不需要训练。没有机器人也可以先试：<code>rtvs demo</code> 在一个练习房间里演示全过程。目前只在仿真中测试过，还没有上过真机。"
ask: "请阅读 https://qureshinomaan.github.io/zh/rtvs/guide.txt ，安装 rtvs，运行 rtvs demo 并把结果给我看。然后写好 look 和 move 两个函数，把它接到我的机器人上。"
film: "影片里的机械臂和无人机按工具包给出的速度运动，播放时加快了；机器狗沿固定路线绕着目标走。房间取自 Stephane Agullo 的<a href=\"https://superspl.at/view?id=cdcec084\">高斯泼溅公寓</a>（<a href=\"https://creativecommons.org/licenses/by/4.0/\">CC BY 4.0</a>）和 Mip-NeRF 360 数据集的花园（Barron 等，CVPR 2022），天空是画上去的。机器人模型来自 MuJoCo Menagerie。"
faq:
- q: "做视觉伺服必须先做手眼标定吗？"
  a: "需要知道相机装在机器人上的方位，但不一定要用标定板。rtvs 的 calibrate 让机器人沿每个轴各做一个小动作，根据画面产生的光流算出相机的角度、位置和焦距，还能发现画面镜像、坐标轴对调或反向。在 60 台仿真机器人上，角度误差通常是 0.25 度。如果相机位置要精确到毫米，请用标定板，工具包里也有对应的工具。"
- q: "没有深度相机能做视觉伺服吗？"
  a: "能。RTVS 从光流推断远近，边走边学，只需要一个普通相机。如果你有深度相机，也可以把深度图交给工具包里的两种经典控制方法。"
- q: "视觉伺服里的交互矩阵是什么？"
  a: "交互矩阵也叫图像雅可比，描述相机运动时图像上每个点怎样移动。对于位于 (x, y)、深度为 Z 的点，它有两行六列，每列对应相机的一个轴。三个平移列要除以深度，所以近处的点移动更多；三个旋转列与深度无关。"
- q: "论文里 RTVS 有多快、多准？"
  a: "在 Habitat 仿真器的八个室内场景中，RTVS 连同光流计算达到 10.52 Hz。平均伺服总时间为 166 秒，DeepMPCVS 为 655 秒；最终误差为 0.02 米和 0.59 度。"
- q: "RTVS 和世界模型是什么关系？"
  a: "两者有一个共同的想法：先预测某个动作之后会看到什么，再选预测结果最好的动作。学习得到的世界模型从数据中得到预测，RTVS 从几何关系中得到预测。论文把自己的方法称为模型预测控制，而不是世界模型。"
---
