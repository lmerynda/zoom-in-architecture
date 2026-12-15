from rules import match

if DEBUG:
    match = traced(match)

if __name__ == "__main__":
    print(match(3))
