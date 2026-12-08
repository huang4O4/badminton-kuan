# ตั้งค่าแจ้งเตือนถึงคิวทาง LINE (checklist สำหรับผู้จัด)

ฟีเจอร์นี้ปิดสนิทจนกว่าจะตั้ง env ครบ 3 ตัว (ข้อ 6) ทำตามลำดับด้านล่าง: รัน migration (ข้อ 5) ก่อน push ส่วน env + Redeploy (ข้อ 6) และกด Verify webhook (ข้อ 7) ทำหลัง push

## 0. เช็กก่อนเริ่ม
- [ ] ใน LINE Developers console: Messaging API channel ของ OA และ LINE Login channel ที่ใช้อยู่ ต้องอยู่ใน **provider เดียวกัน**
- ถ้าไม่ใช่: **หยุด** การเปลี่ยน provider ทำให้ login เดิมพัง และเป็นงานแยกต่างหาก

## 1. ผูก OA กับ LINE Login channel
- [ ] LINE Login channel > Basic settings > **Linked LINE Official Account** = OA ตัวนี้ (OA ต้องอยู่ใต้ provider เดียวกัน)
- ถ้าไม่ผูก: `bot_prompt=aggressive` จะไม่ขึ้นหน้าเพิ่มเพื่อน และการเช็กสถานะเพื่อน (friendship status) ไม่ได้ผลที่ใช้ได้

## 2. เอาค่าจาก Messaging API channel
- [ ] ออก **long-lived channel access token** -> `LINE_MESSAGING_TOKEN`
- [ ] คัดลอก **Channel secret** -> `LINE_MESSAGING_SECRET`
- [ ] คัดลอก **basic ID** ของ OA เช่น `@603hlyhr` -> `LINE_OA_ID`

## 3. Webhook
- [ ] ตั้ง Webhook URL เป็น `https://<site>/api/line/webhook`
- [ ] เปิด **Use webhook**
- ยังไม่ต้องกด **Verify** ตอนนี้ ก่อน deploy โค้ดและตั้ง env (ข้อ 6) route จะตอบ 404 ไปกดในข้อ 7

## 4. LINE OA Manager
- [ ] ปิด auto-reply และ greeting message ถ้าไม่ต้องการ (ตอบกลับฟรี แต่ข้อความทักทายอาจทำผู้เล่นสับสน)
- [ ] เช็กโควต้าฟรีต่อเดือนของแพ็กเกจไทย (คาดว่า 300 ข้อความ) ถ้าน้อยกว่านั้น ให้ตั้ง `LINE_MONTHLY_LIMIT` ต่ำกว่าค่านั้น

## 5. Migration (ทำก่อน push/deploy เสมอ)
- [ ] รัน `supabase/migrations/20261208000018_line_turn_notify.sql` ด้วยมือใน SQL editor ของ Supabase production แล้วรัน check queries ท้ายไฟล์
- โค้ดใหม่ select `sessions.line_notify` ถ้ายังไม่รัน migration จะ error

## 6. Vercel env (Production เท่านั้น ห้ามใส่ใน repo)
- [ ] `LINE_MESSAGING_TOKEN`
- [ ] `LINE_MESSAGING_SECRET`
- [ ] `LINE_OA_ID`
- [ ] (ไม่บังคับ) `LINE_MONTHLY_LIMIT` ค่าเริ่มต้น 290
- [ ] Redeploy

## 7. Verify webhook (หลัง Redeploy เสร็จ)
- [ ] กลับไปที่ Messaging API channel > Webhook settings กด **Verify** ต้องสำเร็จ (ตอบ 200)
- ถ้าได้ 404: env ยังไม่ครบ 3 ตัว หรือยังไม่ได้ Redeploy

## 8. ผู้เล่น
- [ ] ให้ผู้เล่น login ใหม่ที่หน้า share (จะขึ้นหน้าเพิ่มเพื่อน) หรือสแกน QR เพิ่ม OA เอง
- ผู้เล่นที่เป็นเพื่อนกับ OA เท่านั้นที่ได้รับข้อความ
- ผู้จัดดูจำนวนได้ที่ `เพื่อน OA x จาก y คน`

## 9. ใช้งานจริง
- [ ] คืนที่คนเยอะ เปิดสวิตช์ `แจ้งเตือน LINE` ที่หน้าก๊วน สวิตช์ปิดเองเมื่อจบก๊วน
- แพ็กเกจฟรี 300 ข้อความ/เดือน แอปหยุดส่งที่ 290 และหยุดเมื่อ LINE แจ้งว่าโควต้าหมดด้วย
- ข้อความ broadcast ที่ส่งเองจาก OA Manager ใช้โควต้าเดียวกัน
