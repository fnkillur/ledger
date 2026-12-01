package com.teo.ledger;

import java.util.regex.Pattern;

final class PaymentText {

    // 카드사는 "12,000원", 삼성월렛은 "₩12,000", 해외 원화결제는 "KRW 20,991.00"처럼 쓴다.
    // 해외승인은 "AUD 25.50"처럼 외화로 오기도 해서 해외승인 문구만으로 받는다.
    private static final Pattern AMOUNT = Pattern.compile("\\d[\\d,]*\\s*원|[₩￦]\\s*\\d|KRW\\s*\\d|해외승인");

    private PaymentText() {}

    static boolean hasAmount(String text) {
        return AMOUNT.matcher(text).find();
    }
}
