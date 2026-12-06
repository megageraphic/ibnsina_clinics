<%@ Language="VBScript" CodePage=65001 %>
<%
Option Explicit
Response.CodePage = 65001
Response.CharSet = "utf-8"
Response.ContentType = "application/json; charset=utf-8"

' غيّر اسم أو مسار مجلد التخزين على السيرفر من هنا فقط وقت ما تحب
Const LOCAL_STORAGE_DIR = "C:\inetpub\wwwroot\ibnsina_reception\data"

Dim fso, action, rawBody, bookingsPath, settingsPath, usersPath

Set fso = Server.CreateObject("Scripting.FileSystemObject")

EnsureFolderExists LOCAL_STORAGE_DIR

bookingsPath = LOCAL_STORAGE_DIR & "\bookings.json"
settingsPath = LOCAL_STORAGE_DIR & "\settings.json"
usersPath    = LOCAL_STORAGE_DIR & "\users.json"

EnsureFileExists bookingsPath, "[]"
EnsureFileExists settingsPath, "{""schedule"":null,""limits"":{},""apologies"":{}}"
EnsureFileExists usersPath, "[]"

action = LCase(Trim(Request.QueryString("action")))
If action = "" Then action = LCase(Trim(Request.Form("action")))

rawBody = ReadRequestBody()
If action = "" And Len(rawBody) > 0 Then
    action = ExtractSimpleJsonField(rawBody, "action")
End If

Select Case action
    Case "get_init"
        Dim bJson, sJson
        bJson = ReadUtf8File(bookingsPath)
        sJson = ReadUtf8File(settingsPath)
        Response.Write "{""ok"":true,""bookings"":" & bJson & ",""settings"":" & sJson & "}"

    Case "save_settings"
        Dim schedVal, limVal, apolVal, newSettingsJson
        schedVal = ExtractJsonObjectOrArray(rawBody, "schedule")
        limVal   = ExtractJsonObjectOrArray(rawBody, "limits")
        apolVal  = ExtractJsonObjectOrArray(rawBody, "apologies")
        If schedVal = "" Then schedVal = "null"
        If limVal = "" Then limVal = "{}"
        If apolVal = "" Then apolVal = "{}"
        newSettingsJson = "{""schedule"":" & schedVal & ",""limits"":" & limVal & ",""apologies"":" & apolVal & "}"
        WriteUtf8File settingsPath, newSettingsJson
        Response.Write "{""ok"":true}"

    Case "create_booking"
        Dim curHour, curMin, totalMins
        curHour = Hour(Now())
        curMin = Minute(Now())
        totalMins = curHour * 60 + curMin

        ' التحقق من مواعيد الحجز: من 7:00 صباحاً (420 دقيقة) إلى 9:00 مساءً (1260 دقيقة)
        If totalMins < 420 Or totalMins > 1260 Then
            Response.Status = "403 Forbidden"
            Response.Write "{""ok"":false,""error"":""BOOKING_WINDOW_CLOSED""}"
            Response.End
        End If

        Dim bookingObj, existingBookings, updatedBookings, newId
        bookingObj = ExtractJsonObjectOrArray(rawBody, "booking")
        If bookingObj = "" Then bookingObj = rawBody

        existingBookings = Trim(ReadUtf8File(bookingsPath))
        If existingBookings = "" Then existingBookings = "[]"

        newId = Year(Now()) & Right("0" & Month(Now()), 2) & Right("0" & Day(Now()), 2) & "-" & Right("0" & Hour(Now()), 2) & Right("0" & Minute(Now()), 2) & Right("0" & Second(Now()), 2) & "-" & Int((999 - 100 + 1) * Rnd + 100)

        If Right(bookingObj, 1) = "}" Then
            bookingObj = Left(bookingObj, Len(bookingObj) - 1) & ",""id"":""" & newId & """,""created_at"":""" & IsoNow() & """,""status"":""قيد الانتظار""}"
        End If

        If existingBookings = "[]" Then
            updatedBookings = "[" & bookingObj & "]"
        Else
            updatedBookings = Left(existingBookings, Len(existingBookings) - 1) & "," & bookingObj & "]"
        End If

        WriteUtf8File bookingsPath, updatedBookings
        Response.Write "{""ok"":true,""id"":""" & newId & """}"

    Case "update_bookings"
        Dim listJson
        listJson = ExtractJsonObjectOrArray(rawBody, "bookings")
        If Left(Trim(listJson), 1) <> "[" Then
            Response.Status = "400 Bad Request"
            Response.Write "{""ok"":false,""error"":""INVALID_BOOKINGS_ARRAY""}"
            Response.End
        End If
        WriteUtf8File bookingsPath, listJson
        Response.Write "{""ok"":true}"

    Case "get_users"
        Response.Write "{""ok"":true,""users"":" & ReadUtf8File(usersPath) & "}"

    Case "save_users"
        Dim usersJson
        usersJson = ExtractJsonObjectOrArray(rawBody, "users")
        If Left(Trim(usersJson), 1) <> "[" Then
            Response.Status = "400 Bad Request"
            Response.Write "{""ok"":false,""error"":""INVALID_USERS_ARRAY""}"
            Response.End
        End If
        WriteUtf8File usersPath, usersJson
        Response.Write "{""ok"":true}"

    Case Else
        Response.Status = "400 Bad Request"
        Response.Write "{""ok"":false,""error"":""UNKNOWN_ACTION""}"
End Select

Sub EnsureFolderExists(ByVal folderPath)
    If Not fso.FolderExists(folderPath) Then
        fso.CreateFolder folderPath
    End If
End Sub

Sub EnsureFileExists(ByVal filePath, ByVal defaultContent)
    If Not fso.FileExists(filePath) Then
        WriteUtf8File filePath, defaultContent
    End If
End Sub

Function ReadUtf8File(ByVal filePath)
    Dim stm
    Set stm = Server.CreateObject("ADODB.Stream")
    stm.Type = 2 ' adTypeText
    stm.Charset = "utf-8"
    stm.Open
    stm.LoadFromFile filePath
    ReadUtf8File = stm.ReadText
    stm.Close
    Set stm = Nothing
End Function

Sub WriteUtf8File(ByVal filePath, ByVal contentText)
    Dim stm
    Set stm = Server.CreateObject("ADODB.Stream")
    stm.Type = 2 ' adTypeText
    stm.Charset = "utf-8"
    stm.Open
    stm.WriteText contentText
    stm.SaveToFile filePath, 2 ' adSaveCreateOverWrite
    stm.Close
    Set stm = Nothing
End Sub

Function ReadRequestBody()
    If Request.TotalBytes > 0 Then
        Dim binData, stm
        binData = Request.BinaryRead(Request.TotalBytes)
        Set stm = Server.CreateObject("ADODB.Stream")
        stm.Type = 1 ' adTypeBinary
        stm.Open
        stm.Write binData
        stm.Position = 0
        stm.Type = 2 ' adTypeText
        stm.Charset = "utf-8"
        ReadRequestBody = stm.ReadText
        stm.Close
        Set stm = Nothing
    Else
        ReadRequestBody = ""
    End If
End Function

Function IsoNow()
    Dim d
    d = Now()
    IsoNow = Year(d) & "-" & Right("0" & Month(d), 2) & "-" & Right("0" & Day(d), 2) & "T" & Right("0" & Hour(d), 2) & ":" & Right("0" & Minute(d), 2) & ":" & Right("0" & Second(d), 2)
End Function

Function ExtractSimpleJsonField(ByVal jsonText, ByVal fieldName)
    Dim pattern, pos, quoteStart, quoteEnd
    pattern = """" & fieldName & """"
    pos = InStr(1, jsonText, pattern, vbTextCompare)
    If pos = 0 Then
        ExtractSimpleJsonField = ""
        Exit Function
    End If
    pos = InStr(pos + Len(pattern), jsonText, ":")
    If pos = 0 Then
        ExtractSimpleJsonField = ""
        Exit Function
    End If
    quoteStart = InStr(pos + 1, jsonText, """")
    If quoteStart = 0 Then
        ExtractSimpleJsonField = ""
        Exit Function
    End If
    quoteEnd = InStr(quoteStart + 1, jsonText, """")
    If quoteEnd = 0 Then
        ExtractSimpleJsonField = ""
        Exit Function
    End If
    ExtractSimpleJsonField = Mid(jsonText, quoteStart + 1, quoteEnd - quoteStart - 1)
End Function

Function ExtractJsonObjectOrArray(ByVal jsonText, ByVal fieldName)
    Dim pattern, pos, i, ch, startChar, depth, inString, escapeNext, nLen
    pattern = """" & fieldName & """"
    pos = InStr(1, jsonText, pattern, vbTextCompare)
    If pos = 0 Then
        ExtractJsonObjectOrArray = ""
        Exit Function
    End If
    pos = InStr(pos + Len(pattern), jsonText, ":")
    If pos = 0 Then
        ExtractJsonObjectOrArray = ""
        Exit Function
    End If

    nLen = Len(jsonText)
    startChar = ""
    For i = pos + 1 To nLen
        ch = Mid(jsonText, i, 1)
        If ch = "{" Or ch = "[" Then
            startChar = ch
            Exit For
        End If
    Next

    If startChar = "" Then
        ExtractJsonObjectOrArray = ""
        Exit Function
    End If

    depth = 0
    inString = False
    escapeNext = False

    For i = i To nLen
        ch = Mid(jsonText, i, 1)
        If escapeNext Then
            escapeNext = False
        ElseIf ch = "\" And inString Then
            escapeNext = True
        ElseIf ch = """" Then
            inString = Not inString
        ElseIf Not inString Then
            If ch = "{" Or ch = "[" Then
                depth = depth + 1
            ElseIf ch = "}" Or ch = "]" Then
                depth = depth - 1
                If depth = 0 Then
                    ExtractJsonObjectOrArray = Mid(jsonText, InStr(pos + 1, jsonText, startChar), i - InStr(pos + 1, jsonText, startChar) + 1)
                    Exit Function
                End If
            End If
        End If
    Next

    ExtractJsonObjectOrArray = ""
End Function
%>